import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statfsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "../../scripts/lib/paths.js";
import {
  armDigest,
  experimentPreflight,
  generatePlan,
  loadExperimentConfig,
  type ExperimentArm,
  type ExperimentConfig,
  type ExperimentPlan,
  type PlanSlot,
} from "./experiment.js";
import { appendJournal, readJournal, type JournalEntry } from "./journal.js";
import {
  collectTrial,
  runTrial,
  trialLabel,
  type GradeEntry,
  type PhaseName,
  type RequestedTrial,
  type RunTrialOptions,
  type TrialRecord,
} from "./trial.js";
import type { TrialConfig } from "./trial-config.js";

/**
 * The frozen pilot executor (#28). It binds the committed plan to concrete
 * trial ids through the append-only journal, launches only slots that have
 * never started, reconciles partially started trials from their retained
 * artifacts (never by relaunching them), and exports a machine-readable
 * record of every planned slot plus every actual attempt.
 *
 * The executor is deliberately thin: it owns experiment bookkeeping only.
 * Preparation, seeding, execution, submission freezing and grading stay in
 * the single-trial runner; case policy stays in the case tooling.
 */

export class BatchError extends Error {
  constructor(
    public readonly kind: "usage_error" | "config_error" | "plan_error" | "record_error",
    message: string,
  ) {
    super(message);
    this.name = "BatchError";
  }
}

export type BatchRunFn = (options: RunTrialOptions) => Promise<{
  trial_id: string;
  trial_dir: string;
  phases: TrialRecord["phases"];
  submission: TrialRecord["submission"];
  grades: GradeEntry[];
  errors: TrialRecord["errors"];
}>;

export type BatchCollectFn = typeof collectTrial;

export interface BatchTrialConfigFile {
  arm_id: string;
  path: string;
  digest: string;
  config: TrialConfig;
}

export interface BatchLaunch {
  slot_id: string;
  trial_id: string;
  trial_config: string;
  trial_config_digest: string;
}

export interface BatchExecuteResult {
  experiment: string;
  plan_digest: string;
  trial_configs: BatchTrialConfigFile[];
  launched: BatchLaunch[];
  reconciled: string[];
  unstarted: string[];
  stopped: { reason: string; remaining: number } | null;
}

/** Stable, never-reused trial id for a plan slot. */
export function batchTrialId(experiment: string, slot: PlanSlot): string {
  return `${experiment}-${slot.case}-${slot.configuration}-r${slot.repetition}`;
}

/** Allocates the next never-used `<base>-xN` id for an explicit extra attempt. */
function nextReplacementTrialId(base: string, trialsRoot: string, entries: JournalEntry[]): string {
  const used = new Set<string>();
  for (const entry of entries) {
    const trialId = entry["trial_id"];
    if (typeof trialId === "string") used.add(trialId);
  }
  let suffix = 1;
  while (used.has(`${base}-x${suffix}`) || existsSync(path.resolve(trialsRoot, `${base}-x${suffix}`))) {
    suffix += 1;
  }
  return `${base}-x${suffix}`;
}

export function batchTrialsRoot(root: string, config: ExperimentConfig): string {
  return path.join(root, config.retention.dir, "trials");
}

export function batchJournalPath(root: string, config: ExperimentConfig): string {
  return path.join(root, config.retention.dir, "journal.jsonl");
}

/**
 * Derives the single-trial config from the frozen arm — field for field, so
 * the executor cannot drift from the protocol. The profile name is namespaced
 * by the arm; the rest is the arm's declared setting verbatim.
 */
export function deriveBatchTrialConfig(config: ExperimentConfig, arm: ExperimentArm): TrialConfig {
  return {
    schema_version: 1,
    runtime: arm.runtime,
    profile: `batch-${arm.id}`,
    model: arm.model,
    isolation: config.isolation,
    agent_timeout_ms: config.agent_timeout_ms,
    collect_timeout_ms: config.collect_timeout_ms,
    forward_env: arm.forward_env,
    credential_bridge: arm.credential_bridge,
    npm_cache: config.npm_cache,
  };
}

/** Writes one derived trial config per arm and returns its exact-bytes digest. */
function materializeTrialConfigs(
  root: string,
  config: ExperimentConfig,
): BatchTrialConfigFile[] {
  const dir = path.join(root, config.retention.dir);
  mkdirSync(dir, { recursive: true });
  return config.configurations.map((arm) => {
    const file = path.join(dir, `${arm.id}.trial.config.json`);
    const bytes = `${JSON.stringify(deriveBatchTrialConfig(config, arm), null, 2)}\n`;
    writeFileSync(file, bytes, "utf8");
    return {
      arm_id: arm.id,
      path: file,
      digest: sha256(bytes),
      config: deriveBatchTrialConfig(config, arm),
    };
  });
}

function sha256(content: string | Buffer): string {
  return `sha256:${createHash("sha256").update(content).digest("hex")}`;
}

function planPathFor(root: string, name: string): string {
  return path.join(root, "experiments", `${name}.plan.json`);
}

function readJsonFile<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/**
 * Loads and verifies the committed plan against the current config and case
 * trees. A stale plan is a hard failure: results must be attributable to the
 * exact frozen protocol the plan names.
 */
export function loadFrozenPlan(
  configPath: string,
  root: string = repoRoot(),
): { config: ExperimentConfig; configDigest: string; plan: ExperimentPlan } {
  const loaded = loadExperimentConfig(configPath);
  const planPath = planPathFor(root, loaded.config.name);
  const committed = readJsonFile<ExperimentPlan>(planPath);
  if (committed === null) {
    throw new BatchError("plan_error", `plan file not found: ${path.relative(root, planPath)} — run --plan first`);
  }
  const expected = generatePlan(loaded.config, loaded.digest, root);
  if (JSON.stringify(committed) !== JSON.stringify(expected)) {
    throw new BatchError(
      "plan_error",
      `plan file ${path.relative(root, planPath)} is stale — it no longer matches the config and case trees; regenerate with --plan`,
    );
  }
  return { config: loaded.config, configDigest: loaded.digest, plan: committed };
}

function latestBySlot(entries: JournalEntry[], slotId: string): JournalEntry | undefined {
  return entries.filter((e) => e["slot_id"] === slotId).at(-1);
}

function journalBinding(entries: JournalEntry[]): Map<string, string> {
  const binding = new Map<string, string>();
  for (const entry of entries) {
    if (entry.kind !== "launched" && entry.kind !== "replacement") continue;
    const slot = entry["slot_id"];
    const trial = entry["trial_id"];
    if (typeof slot === "string" && typeof trial === "string") binding.set(slot, trial);
  }
  return binding;
}

function hasEntry(
  entries: JournalEntry[],
  kind: JournalEntry["kind"],
  predicate: (entry: JournalEntry) => boolean,
): boolean {
  return entries.some((entry) => entry.kind === kind && predicate(entry));
}

function recordUnstarted(
  journalFile: string,
  entries: JournalEntry[],
  slot: PlanSlot,
  reason: string,
): void {
  const latest = latestBySlot(entries, slot.slot_id);
  if (latest?.kind === "unstarted" && latest["reason"] === reason) return;
  const entry = appendJournal(journalFile, {
    kind: "unstarted",
    slot_id: slot.slot_id,
    trial_index: slot.order,
    case: slot.case,
    configuration: slot.configuration,
    repetition: slot.repetition,
    reason,
  });
  entries.push(entry);
}

function recordInvalid(
  journalFile: string,
  entries: JournalEntry[],
  slot: PlanSlot,
  trialId: string,
  kind: string,
  reason: string,
  trialDir: string,
): void {
  if (
    hasEntry(
      entries,
      "invalid_attempt",
      (e) => e["trial_id"] === trialId && e["kind_detail"] === kind && e["reason"] === reason,
    )
  ) {
    return;
  }
  const entry = appendJournal(journalFile, {
    kind: "invalid_attempt",
    slot_id: slot.slot_id,
    trial_id: trialId,
    trial_index: slot.order,
    case: slot.case,
    configuration: slot.configuration,
    repetition: slot.repetition,
    kind_detail: kind,
    reason,
    trial_dir: path.relative(path.dirname(journalFile), trialDir),
  });
  entries.push(entry);
}

function recordSubmission(
  journalFile: string,
  entries: JournalEntry[],
  slot: PlanSlot,
  trialId: string,
  record: TrialRecord,
): void {
  const submission = record.submission;
  const status = submission?.status ?? "absent";
  const digest = submission?.digest ?? null;
  const latest = entries
    .filter((e) => e.kind === "submission_recorded" && e["trial_id"] === trialId)
    .at(-1);
  if (latest !== undefined && latest["status"] === status && latest["submission_digest"] === digest) return;
  const entry = appendJournal(journalFile, {
    kind: "submission_recorded",
    slot_id: slot.slot_id,
    trial_id: trialId,
    trial_index: slot.order,
    status,
    complete: status === "frozen",
    submission_digest: digest,
    files: submission?.files ?? 0,
    reason: submission?.reason ?? null,
  });
  entries.push(entry);
}

function recordGrades(
  journalFile: string,
  entries: JournalEntry[],
  slot: PlanSlot,
  trialId: string,
  record: TrialRecord,
): void {
  for (const grade of record.grades) {
    const exists = entries.some(
      (e) => e.kind === "grade_recorded" && e["trial_id"] === trialId && e["grade_seq"] === grade.seq,
    );
    if (exists) continue;
    const entry = appendJournal(journalFile, {
      kind: "grade_recorded",
      slot_id: slot.slot_id,
      trial_id: trialId,
      trial_index: slot.order,
      grade_seq: grade.seq,
      outcome: grade.outcome,
      grader_tree_digest: grade.grader_tree_digest,
      submission_digest: grade.submission_digest,
    });
    entries.push(entry);
  }
}

function needsCollection(record: TrialRecord): boolean {
  if (record.grades.length === 0) return true;
  for (const phase of ["submission", "grading", "finalization"] as PhaseName[]) {
    if (record.phases[phase]?.state !== "done") return true;
  }
  return false;
}

/**
 * The newest grade is the current outcome: a regrade under a fixed grader is
 * appended to the ledger, so an earlier non-verdict outcome must not mask it.
 * This matches the smoke classifier's `grades[grades.length - 1]` convention.
 */
function latestJudgment(record: TrialRecord): "pass" | "fail" | null {
  const latest = record.grades.at(-1);
  if (latest !== undefined && (latest.outcome === "pass" || latest.outcome === "fail")) return latest.outcome;
  return null;
}

function invalidReason(record: TrialRecord): { kind: string; reason: string } | null {
  if (latestJudgment(record) !== null) return null;
  const failed = record.errors.find((e) => e.kind !== "interrupted") ?? record.errors[0];
  if (failed !== undefined) {
    return { kind: failed.kind, reason: `${failed.phase ?? "unknown"}:${failed.kind}` };
  }
  const latest = record.grades.at(-1);
  if (latest !== undefined) return { kind: "grade_outcome", reason: `grade:${latest.outcome}` };
  if (record.submission?.status === "frozen") {
    return { kind: "ungraded", reason: "frozen submission has no grade" };
  }
  return {
    kind: "submission",
    reason: `submission:${record.submission?.status ?? "absent"}`,
  };
}

interface ReconcileOptions {
  root: string;
  journalFile: string;
  entries: JournalEntry[];
  slot: PlanSlot;
  trialId: string;
  trialDir: string;
  collectFn: BatchCollectFn;
}

/**
 * Reads a started trial's artifacts and journals the facts they carry. If
 * the trial stopped before submission/grading/finalization, it is finished
 * through `collectTrial`, which never invokes the agent runtime. A missing
 * or malformed record is an invalid attempt, never a reason to relaunch.
 */
async function reconcileTrial(options: ReconcileOptions): Promise<void> {
  const recordFile = path.join(options.trialDir, "trial.json");
  const requestFile = path.join(options.trialDir, "request.json");
  if (!existsSync(recordFile) || !existsSync(requestFile)) {
    recordInvalid(
      options.journalFile,
      options.entries,
      options.slot,
      options.trialId,
      "record_error",
      "trial directory exists but request.json/trial.json is missing",
      options.trialDir,
    );
    return;
  }
  let record = readJsonFile<TrialRecord>(recordFile);
  if (record === null || record.schema_version !== 1 || record.trial_id !== options.trialId) {
    recordInvalid(
      options.journalFile,
      options.entries,
      options.slot,
      options.trialId,
      "record_error",
      "trial.json is malformed or names a different trial",
      options.trialDir,
    );
    return;
  }
  if (needsCollection(record)) {
    try {
      await options.collectFn({ trialDir: options.trialDir, root: options.root });
      record = readJsonFile<TrialRecord>(recordFile) ?? record;
    } catch {
      recordInvalid(
        options.journalFile,
        options.entries,
        options.slot,
        options.trialId,
        "collection_error",
        "collection failed from retained artifacts",
        options.trialDir,
      );
      // The artifacts on disk remain the authoritative evidence. Recording
      // the invalid attempt is enough; stale pre-collection facts must not
      // be re-journaled as if collection had succeeded.
      return;
    }
  }
  recordSubmission(options.journalFile, options.entries, options.slot, options.trialId, record);
  recordGrades(options.journalFile, options.entries, options.slot, options.trialId, record);
  const invalid = invalidReason(record);
  if (invalid !== null) {
    recordInvalid(
      options.journalFile,
      options.entries,
      options.slot,
      options.trialId,
      invalid.kind,
      invalid.reason,
      options.trialDir,
    );
  }
}

function freeBytesAt(dir: string): number {
  const stats = statfsSync(dir);
  return Number(stats.bavail) * Number(stats.bsize);
}

function systemicPreflightReason(report: ReturnType<typeof experimentPreflight>): string | null {
  if (report.config_errors.length > 0) return "preflight: invalid experiment config";
  if (!report.yuurei_pin_ok) return "preflight: yuurei version does not match the pinned dependency";
  const badCase = report.cases.find((c) => !c.ok);
  if (badCase !== undefined) return `preflight: case ${badCase.slug} is not runnable`;
  if (!report.npm_cache_ok) return "preflight: npm cache route is not resolvable";
  if (!report.retention_writable) return "preflight: retention directory is not writable";
  if (report.capacity_ok === false) return "preflight: retention capacity is below the required free bytes";
  return null;
}

export interface ExecuteBatchOptions {
  configPath: string;
  root?: string;
  trialsDir?: string;
  signal?: AbortSignal;
  runFn?: BatchRunFn;
  collectFn?: BatchCollectFn;
  /** Injectable preflight so tests exercise the blocked path without a runtime. */
  preflightFn?: typeof experimentPreflight;
  /** Injectable capacity probe; defaults to statfs on the retention dir. */
  freeBytesFn?: (dir: string) => number;
  /**
   * Explicit extra attempts for already-started slots. Each request allocates
   * a fresh `<base>-xN` trial id and journals a `replacement` binding; it never
   * reuses or silently relaunches an existing id.
   */
  replacements?: readonly string[];
}

/**
 * Executes (or resumes) the frozen plan. Only never-started slots launch:
 * every journal-bound or on-disk trial is reconciled from its artifacts.
 * Unstarted slots are journaled with an explicit reason, so an incomplete
 * batch is never mistaken for a complete one.
 */
export async function executeBatch(options: ExecuteBatchOptions): Promise<BatchExecuteResult> {
  const root = options.root ?? repoRoot();
  const { config, configDigest, plan } = loadFrozenPlan(options.configPath, root);
  const journalFile = batchJournalPath(root, config);
  const read = readJournal(journalFile);
  if (!read.ok) {
    throw new BatchError("record_error", `journal is invalid: ${read.errors.join("; ")}`);
  }
  const entries = read.entries;
  const plannedEvents = entries.filter((e) => e.kind === "planned");
  const lastPlanned = plannedEvents.at(-1);
  if (lastPlanned === undefined) {
    entries.push(
      appendJournal(journalFile, {
        kind: "planned",
        plan_digest: plan.plan_digest,
        slots: plan.slots.length,
      }),
    );
  } else if (lastPlanned["plan_digest"] !== plan.plan_digest) {
    throw new BatchError(
      "plan_error",
      `journal's latest planned digest ${String(lastPlanned["plan_digest"])} does not match the plan file ${plan.plan_digest} — start a new experiment version rather than editing a frozen one`,
    );
  }

  const trialConfigs = materializeTrialConfigs(root, config);
  const configByArm = new Map(trialConfigs.map((c) => [c.arm_id, c]));
  const trialsRoot = path.resolve(options.trialsDir ?? batchTrialsRoot(root, config));
  const freeBytes = options.freeBytesFn ?? freeBytesAt;
  const collectFn = options.collectFn ?? collectTrial;
  const runFn = options.runFn ?? runTrial;
  const preflightFn = options.preflightFn ?? experimentPreflight;
  const preflight = preflightFn({ configPath: options.configPath, root });
  const systemic = systemicPreflightReason(preflight);

  const result: BatchExecuteResult = {
    experiment: config.name,
    plan_digest: plan.plan_digest,
    trial_configs: trialConfigs,
    launched: [],
    reconciled: [],
    unstarted: [],
    stopped: null,
  };
  const armReason = new Map(preflight.arms.map((arm) => [arm.id, arm.ready ? null : `preflight: ${arm.detail}`]));
  const binding = journalBinding(entries);
  const isStarted = (slot: PlanSlot): boolean =>
    binding.has(slot.slot_id) || existsSync(path.resolve(trialsRoot, batchTrialId(config.name, slot)));

  if (systemic !== null) {
    for (const slot of plan.slots) {
      if (isStarted(slot)) continue;
      recordUnstarted(journalFile, entries, slot, systemic);
      result.unstarted.push(slot.slot_id);
    }
    result.stopped = { reason: systemic, remaining: result.unstarted.length };
    return result;
  }

  for (const [index, slot] of plan.slots.entries()) {
    if (options.signal?.aborted === true) {
      const reason = "controller interrupted before launch";
      const pending = plan.slots.slice(index).filter((remaining) => !isStarted(remaining));
      for (const remaining of pending) {
        recordUnstarted(journalFile, entries, remaining, reason);
        result.unstarted.push(remaining.slot_id);
      }
      result.stopped = { reason, remaining: pending.length };
      break;
    }

    const trialId = batchTrialId(config.name, slot);
    const trialDir = path.resolve(trialsRoot, trialId);
    const bound = binding.get(slot.slot_id) ?? (existsSync(trialDir) ? trialId : undefined);
    if (bound !== undefined) {
      if (!binding.has(slot.slot_id)) {
        appendJournal(journalFile, {
          kind: "launched",
          slot_id: slot.slot_id,
          trial_id: bound,
          trial_index: slot.order,
          case: slot.case,
          configuration: slot.configuration,
          repetition: slot.repetition,
          recovered: true,
          reason: "trial directory existed without a journal launch entry",
        });
      }
      await reconcileTrial({
        root,
        journalFile,
        entries,
        slot,
        trialId: bound,
        trialDir: path.resolve(trialsRoot, bound),
        collectFn,
      });
      result.reconciled.push(bound);
      continue;
    }

    const reason = armReason.get(slot.configuration);
    if (reason !== null && reason !== undefined) {
      recordUnstarted(journalFile, entries, slot, reason);
      result.unstarted.push(slot.slot_id);
      continue;
    }

    try {
      if (freeBytes(path.join(root, config.retention.dir)) < config.retention.required_free_bytes) {
        const stopReason = "retention capacity is below required_free_bytes";
        const pending = plan.slots.slice(index).filter((remaining) => !isStarted(remaining));
        for (const remaining of pending) {
          recordUnstarted(journalFile, entries, remaining, stopReason);
          result.unstarted.push(remaining.slot_id);
        }
        result.stopped = { reason: stopReason, remaining: pending.length };
        break;
      }
    } catch {
      // A failed capacity probe must not turn into a launch — it is recorded
      // as an explicit non-start instead.
      recordUnstarted(journalFile, entries, slot, "retention capacity could not be read");
      result.unstarted.push(slot.slot_id);
      continue;
    }

    const trialConfig = configByArm.get(slot.configuration);
    if (trialConfig === undefined) {
      recordUnstarted(journalFile, entries, slot, "no derived trial config for this arm");
      result.unstarted.push(slot.slot_id);
      continue;
    }
    appendJournal(journalFile, {
      kind: "launched",
      slot_id: slot.slot_id,
      trial_id: trialId,
      trial_index: slot.order,
      case: slot.case,
      configuration: slot.configuration,
      repetition: slot.repetition,
      plan_digest: plan.plan_digest,
      config_digest: configDigest,
      arm_digest: armDigest(config.configurations.find((a) => a.id === slot.configuration) as ExperimentArm),
      trial_config: trialConfig.path,
      trial_config_digest: trialConfig.digest,
      runtime: trialConfig.config.runtime,
      requested_model: trialConfig.config.model,
      diagnostic: false,
    });
    result.launched.push({
      slot_id: slot.slot_id,
      trial_id: trialId,
      trial_config: trialConfig.path,
      trial_config_digest: trialConfig.digest,
    });
    binding.set(slot.slot_id, trialId);

    try {
      await runFn({
        configPath: trialConfig.path,
        slug: slot.case,
        trialId,
        outDir: trialsRoot,
        root,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
    } catch {
      // The trial record and artifacts are authoritative even when the
      // runner throws. Reconcile what landed; never relaunch this id.
    }
    await reconcileTrial({
      root,
      journalFile,
      entries,
      slot,
      trialId,
      trialDir,
      collectFn,
    });
    result.reconciled.push(trialId);
  }

  if (result.stopped === null && options.replacements !== undefined && options.replacements.length > 0) {
    const requested = new Set<string>();
    for (const slotId of options.replacements) {
      if (requested.has(slotId)) {
        throw new BatchError("usage_error", `replacement slot ${slotId} requested more than once in one batch`);
      }
      requested.add(slotId);
      const slot = plan.slots.find((candidate) => candidate.slot_id === slotId);
      if (slot === undefined) {
        throw new BatchError("usage_error", `replacement slot ${slotId} is not in the frozen plan`);
      }
      const baseId = batchTrialId(config.name, slot);
      const previous = binding.get(slot.slot_id) ?? (existsSync(path.resolve(trialsRoot, baseId)) ? baseId : undefined);
      if (previous === undefined) {
        throw new BatchError(
          "usage_error",
          `replacement slot ${slotId} has no prior attempt — execute the frozen plan before requesting an extra trial`,
        );
      }
      const reason = armReason.get(slot.configuration);
      if (reason !== null && reason !== undefined) {
        throw new BatchError("config_error", `replacement slot ${slotId} cannot start: ${reason}`);
      }
      const trialConfig = configByArm.get(slot.configuration);
      if (trialConfig === undefined) {
        throw new BatchError("config_error", `replacement slot ${slotId} has no derived trial config`);
      }
      if (freeBytes(path.join(root, config.retention.dir)) < config.retention.required_free_bytes) {
        throw new BatchError(
          "record_error",
          `replacement slot ${slotId} not launched: retention capacity is below required_free_bytes`,
        );
      }
      const replacementId = nextReplacementTrialId(baseId, trialsRoot, entries);
      appendJournal(journalFile, {
        kind: "replacement",
        slot_id: slot.slot_id,
        trial_id: replacementId,
        replaces: previous,
        trial_index: slot.order,
        case: slot.case,
        configuration: slot.configuration,
        repetition: slot.repetition,
        plan_digest: plan.plan_digest,
        config_digest: configDigest,
        arm_digest: armDigest(
          config.configurations.find((a) => a.id === slot.configuration) as ExperimentArm,
        ),
        trial_config: trialConfig.path,
        trial_config_digest: trialConfig.digest,
        runtime: trialConfig.config.runtime,
        requested_model: trialConfig.config.model,
        reason: "explicit replacement requested",
        diagnostic: false,
      });
      result.launched.push({
        slot_id: slot.slot_id,
        trial_id: replacementId,
        trial_config: trialConfig.path,
        trial_config_digest: trialConfig.digest,
      });
      binding.set(slot.slot_id, replacementId);

      try {
        await runFn({
          configPath: trialConfig.path,
          slug: slot.case,
          trialId: replacementId,
          outDir: trialsRoot,
          root,
          ...(options.signal !== undefined ? { signal: options.signal } : {}),
        });
      } catch {
        // The retained record is authoritative even when the runner throws.
      }
      await reconcileTrial({
        root,
        journalFile,
        entries,
        slot,
        trialId: replacementId,
        trialDir: path.resolve(trialsRoot, replacementId),
        collectFn,
      });
      result.reconciled.push(replacementId);
    }
  }

  return result;
}

// ------------------------------------------------------------- export ----

export type TrialStatus =
  | "judged"
  | "timeout_with_grade"
  | "invalid"
  | "malformed"
  | "unstarted";

export interface ExportPhase {
  state: string;
  elapsed_ms: number | null;
}

export interface ExportGrade {
  seq: number;
  outcome: string;
  grader_tree_digest: string;
  submission_digest: string;
  invariants: { id: string; passed: boolean }[];
}

export interface ExportTrial {
  trial_id: string;
  trial_label: string;
  slot_id: string | null;
  trial_index: number | null;
  attempt_index: number;
  classification: "measured" | "diagnostic";
  status: TrialStatus;
  requested_configuration_id: string | null;
  requested_configuration: {
    runtime: string | null;
    model: string | null;
    provider_endpoint: string | null;
    arm_digest: string | null;
  };
  observed_configuration_id: string | null;
  observed_configuration: {
    configuration_id: string | null;
    runtime: string | null;
    runtime_version: string | null;
    model_requested: string | null;
    model_resolved: string | null;
    model_fallback: boolean | null;
    profile_digest: string | null;
  } | null;
  case: string;
  repetition: number | null;
  phases: Record<string, ExportPhase>;
  phase_status: string | null;
  execution: {
    exit_code: number | null;
    signal: string | null;
    timed_out: boolean;
    duration_ms: number | null;
    started_at: string | null;
    finished_at: string | null;
  } | null;
  elapsed_ms: number | null;
  submission: {
    status: string;
    complete: boolean;
    digest: string | null;
    files: number;
    reason: string | null;
  } | null;
  per_invariant: { id: string; passed: boolean }[];
  grades: ExportGrade[];
  verdict: "pass" | "fail" | null;
  invalid_reason: { kind: string; reason: string } | null;
  usage: TrialRecord["usage"];
  cost: TrialRecord["cost"];
  evidence: {
    trial_dir: string;
    request: string | null;
    record: string | null;
    evidence_manifest: string | null;
    grades: string[];
  };
}

export interface ExportCell {
  case: string;
  configuration: string;
  planned: number;
  started: number;
  unstarted: number;
  attempts: number;
  judged: number;
  passed: number;
  failed: number;
  timeout_with_grade: number;
  invalid: number;
  label: string;
  invariants: { id: string; passed: number; judged: number }[];
}

export interface ExperimentExport {
  schema_version: 1;
  experiment: string;
  plan_digest: string;
  config_digest: string;
  generated_from: {
    plan: string;
    journal: string;
    trials_root: string;
    retention_dir: string;
  };
  requested_configurations: {
    id: string;
    digest: string;
    runtime: string;
    model: string;
    provider_endpoint: string;
  }[];
  observed_configurations: {
    configuration_id: string | null;
    runtime: string | null;
    model_requested: string | null;
    model_resolved: string | null;
  }[];
  counts: {
    planned_slots: number;
    started_slots: number;
    judged_trials: number;
    passed: number;
    failed: number;
    timeout_with_grade: number;
    invalid_trials: number;
    unstarted_slots: number;
    extra_trials: number;
  };
  usage_coverage: {
    basis: "judged measured trials";
    observed_trials: number;
    missing_trials: number;
    complete: boolean;
    input_tokens_total: number | null;
    output_tokens_total: number | null;
  };
  cost_coverage: {
    reported_trials: number;
    absent_trials: number;
    unknown_trials: number;
    amounts: { amount: number; currency: string; source: string | null }[];
  };
  cells: ExportCell[];
  slots: {
    slot_id: string;
    order: number;
    case: string;
    configuration: string;
    repetition: number;
    status: TrialStatus;
    unstarted_reason: string | null;
    attempts: ExportTrial[];
  }[];
  extra_trials: ExportTrial[];
  reconciliation: {
    consistent: boolean;
    notes: string[];
  };
  confounds: string[];
  visibility_limitations: string;
}

function evidencePath(root: string, file: string): string {
  const rel = path.relative(root, file);
  return rel === "" || rel.startsWith("..") || path.isAbsolute(rel) ? path.basename(file) : rel;
}

function requestPath(root: string, trialDir: string, name: string): string | null {
  const file = path.join(trialDir, name);
  return existsSync(file) ? evidencePath(root, file) : null;
}

function phasesOf(record: TrialRecord | null): Record<string, ExportPhase> {
  if (record === null) return {};
  return Object.fromEntries(
    Object.entries(record.phases).map(([name, phase]) => [
      name,
      { state: phase.state, elapsed_ms: phase.elapsed_ms },
    ]),
  );
}

function sumElapsed(record: TrialRecord | null): number | null {
  if (record === null) return null;
  const values = Object.values(record.phases)
    .map((p) => p.elapsed_ms)
    .filter((v): v is number => typeof v === "number");
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0);
}

function armForRequest(config: ExperimentConfig, request: RequestedTrial | null): ExperimentArm | null {
  if (request === null) return null;
  const matches = config.configurations.filter(
    (arm) => arm.runtime === request.runtime.kind && arm.model === request.runtime.requested_model,
  );
  return matches.length === 1 ? (matches[0] as ExperimentArm) : null;
}

function trialFromDir(options: {
  root: string;
  config: ExperimentConfig;
  plan: ExperimentPlan;
  trialDir: string;
  slot: PlanSlot | null;
  attemptIndex: number;
}): ExportTrial {
  const { root, config, plan, trialDir, slot, attemptIndex } = options;
  const record = readJsonFile<TrialRecord>(path.join(trialDir, "trial.json"));
  const request = readJsonFile<RequestedTrial>(path.join(trialDir, "request.json"));
  const trialId = record?.trial_id ?? request?.trial_id ?? path.basename(trialDir);
  const boundArm =
    slot === null ? armForRequest(config, request) : (config.configurations.find((a) => a.id === slot.configuration) ?? null);
  const pinnedArm = plan.configurations.find((a) => a.id === boundArm?.id);
  const latest = record?.grades.at(-1);
  const verdict = latest !== undefined && (latest.outcome === "pass" || latest.outcome === "fail") ? latest.outcome : null;
  const timedOut = record?.realized?.execution?.timed_out === true;
  const invalid = record === null ? { kind: "record_error", reason: "trial record is missing or malformed" } : invalidReason(record);
  const status: TrialStatus =
    record === null
      ? "malformed"
      : verdict !== null
        ? timedOut
          ? "timeout_with_grade"
          : "judged"
        : "invalid";
  const grades = (record?.grades ?? []).map((g) => ({
    seq: g.seq,
    outcome: g.outcome,
    grader_tree_digest: g.grader_tree_digest,
    submission_digest: g.submission_digest,
    invariants: (g.invariants ?? []).map((i) => ({ id: i.id, passed: i.passed })),
  }));
  const submission = record?.submission
    ? {
        status: record.submission.status,
        complete: record.submission.status === "frozen",
        digest: record.submission.digest,
        files: record.submission.files,
        reason: record.submission.reason,
      }
    : null;
  return {
    trial_id: trialId,
    trial_label: record?.label ?? trialLabel(trialId),
    slot_id: slot?.slot_id ?? null,
    trial_index: slot?.order ?? null,
    attempt_index: attemptIndex,
    classification: slot === null ? "diagnostic" : "measured",
    status,
    requested_configuration_id: boundArm?.id ?? null,
    requested_configuration: {
      runtime: boundArm?.runtime ?? request?.runtime.kind ?? null,
      model: boundArm?.model ?? request?.runtime.requested_model ?? null,
      provider_endpoint: boundArm?.provider_endpoint ?? null,
      arm_digest: pinnedArm?.digest ?? null,
    },
    observed_configuration_id: boundArm?.id ?? null,
    observed_configuration:
      request === null && record === null
        ? null
        : {
            configuration_id: boundArm?.id ?? null,
            runtime: record?.realized?.runtime.id ?? request?.runtime.kind ?? null,
            runtime_version: record?.realized?.runtime.version ?? request?.versions.runtime_cli ?? null,
            model_requested: record?.realized?.model.requested ?? request?.runtime.requested_model ?? null,
            model_resolved: record?.realized?.model.resolved ?? null,
            model_fallback: record?.realized?.model.fallback ?? null,
            profile_digest: record?.realized?.profile.digest ?? null,
          },
    case: record?.case ?? request?.case.slug ?? slot?.case ?? "?",
    repetition: slot?.repetition ?? repetitionFromTrialId(trialId),
    phases: phasesOf(record),
    phase_status: record === null ? null : (record.phases.finalization?.state ?? record.phases.execution?.state ?? null),
    execution: record?.realized?.execution
      ? {
          exit_code: record.realized.execution.exit_code,
          signal: record.realized.execution.signal,
          timed_out: record.realized.execution.timed_out,
          duration_ms: record.realized.execution.duration_ms,
          started_at: record.realized.started_at,
          finished_at: record.realized.finished_at,
        }
      : null,
    elapsed_ms: sumElapsed(record),
    submission,
    per_invariant: (latest?.invariants ?? []).map((i) => ({ id: i.id, passed: i.passed })),
    grades,
    verdict,
    invalid_reason: verdict === null ? invalid : null,
    usage: record?.usage ?? null,
    cost: record?.cost ?? null,
    evidence: {
      trial_dir: evidencePath(root, trialDir),
      request: requestPath(root, trialDir, "request.json"),
      record: requestPath(root, trialDir, "trial.json"),
      evidence_manifest: requestPath(root, trialDir, "evidence-manifest.json"),
      grades: (record?.grades ?? []).map((g) => evidencePath(root, path.join(trialDir, g.report_file))),
    },
  };
}

function repetitionFromTrialId(trialId: string): number | null {
  const match = /-r(\d+)$/.exec(trialId);
  return match === null ? null : Number(match[1]);
}

function cellLabel(judged: number, passed: number): string {
  if (judged === 0) return "insufficient valid observations";
  if (passed === judged) return `${passed}/${judged} judged trials passed`;
  if (passed === 0) return `0/${judged} passed`;
  return "mixed in this sample";
}

export interface BuildExportOptions {
  configPath: string;
  trialsDir?: string;
  root?: string;
}

/** Builds the machine-readable export from the plan, journal and retained trials. */
export function buildBatchExport(options: BuildExportOptions): ExperimentExport {
  const root = options.root ?? repoRoot();
  const loaded = loadExperimentConfig(options.configPath);
  const config = loaded.config;
  const planPath = planPathFor(root, config.name);
  const plan = readJsonFile<ExperimentPlan>(planPath);
  if (plan === null) {
    throw new BatchError("plan_error", `plan file not found: ${path.relative(root, planPath)} — run --plan first`);
  }
  if (loaded.digest !== plan.config_digest) {
    throw new BatchError(
      "plan_error",
      `config digest ${loaded.digest} does not match the plan's pinned config_digest ${plan.config_digest} — regenerate the plan before exporting`,
    );
  }
  const journalFile = batchJournalPath(root, config);
  const journalRead = existsSync(journalFile)
    ? readJournal(journalFile)
    : { ok: true, entries: [] as JournalEntry[], errors: [] as string[] };
  const entries = journalRead.entries;
  const trialsRoot = path.resolve(options.trialsDir ?? batchTrialsRoot(root, config));
  const trialDirs = existsSync(trialsRoot)
    ? readdirSync(trialsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(trialsRoot, entry.name))
        .sort()
    : [];

  // Every launched/replacement entry is a linkage, not just the latest per
  // slot: a replacement must not erase the earlier attempt's slot binding.
  const slotByTrialId = new Map<string, PlanSlot>();
  for (const entry of entries) {
    if (entry.kind !== "launched" && entry.kind !== "replacement") continue;
    const slotId = entry["slot_id"];
    const trialId = entry["trial_id"];
    if (typeof slotId !== "string" || typeof trialId !== "string") continue;
    const slot = plan.slots.find((s) => s.slot_id === slotId);
    if (slot !== undefined) slotByTrialId.set(trialId, slot);
  }
  const slotForDir = (dir: string): PlanSlot | null => {
    const id = path.basename(dir);
    const bound = slotByTrialId.get(id);
    if (bound !== undefined) return bound;
    const request = readJsonFile<RequestedTrial>(path.join(dir, "request.json"));
    const arm = armForRequest(config, request);
    const rep = repetitionFromTrialId(id);
    if (arm === null || rep === null) return null;
    return plan.slots.find(
      (s) => s.case === (request?.case.slug ?? "") && s.configuration === arm.id && s.repetition === rep,
    ) ?? null;
  };

  const trialOrder = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== "launched" && entry.kind !== "replacement") continue;
    const trialId = entry["trial_id"];
    if (typeof trialId === "string") trialOrder.set(trialId, entry.seq);
  }

  const attemptsBySlot = new Map<string, ExportTrial[]>();
  const extraTrials: ExportTrial[] = [];
  const seenTrialIds = new Set<string>();
  for (const dir of trialDirs) {
    const slot = slotForDir(dir);
    if (slot === null) {
      const extra = trialFromDir({
        root,
        config,
        plan,
        trialDir: dir,
        slot: null,
        attemptIndex: 1,
      });
      seenTrialIds.add(extra.trial_id);
      extraTrials.push(extra);
      continue;
    }
    const attempts = attemptsBySlot.get(slot.slot_id) ?? [];
    const attempt = trialFromDir({
      root,
      config,
      plan,
      trialDir: dir,
      slot,
      attemptIndex: attempts.length + 1,
    });
    seenTrialIds.add(attempt.trial_id);
    attempts.push(attempt);
    attemptsBySlot.set(slot.slot_id, attempts);
  }

  // A journal launch/replacement binding is proof the attempt started even
  // when no trial directory survived (for example runTrial threw a config
  // error before the directory was created, or evidence was removed). Such a
  // slot is an invalid attempt, never "unstarted": the journal and the
  // machine-readable export must agree.
  let missingBoundEvidence = 0;
  for (const [trialId, slot] of slotByTrialId) {
    if (seenTrialIds.has(trialId)) continue;
    missingBoundEvidence += 1;
    const attempts = attemptsBySlot.get(slot.slot_id) ?? [];
    attempts.push(
      trialFromDir({
        root,
        config,
        plan,
        trialDir: path.resolve(trialsRoot, trialId),
        slot,
        attemptIndex: attempts.length + 1,
      }),
    );
    attemptsBySlot.set(slot.slot_id, attempts);
    seenTrialIds.add(trialId);
  }

  // Attempt order follows the append-only journal. Unjournaled directories
  // (hand-recovered evidence) sort after bound attempts, deterministically.
  for (const attempts of attemptsBySlot.values()) {
    attempts.sort((a, b) => {
      const left = trialOrder.get(a.trial_id) ?? Number.MAX_SAFE_INTEGER;
      const right = trialOrder.get(b.trial_id) ?? Number.MAX_SAFE_INTEGER;
      return left === right ? a.trial_id.localeCompare(b.trial_id) : left - right;
    });
    attempts.forEach((attempt, index) => {
      attempt.attempt_index = index + 1;
    });
  }

  const slots = plan.slots.map((slot) => {
    const attempts = attemptsBySlot.get(slot.slot_id) ?? [];
    const latest = attempts.at(-1);
    const latestUnstarted = entries
      .filter((e) => e.kind === "unstarted" && e["slot_id"] === slot.slot_id)
      .at(-1);
    return {
      slot_id: slot.slot_id,
      order: slot.order,
      case: slot.case,
      configuration: slot.configuration,
      repetition: slot.repetition,
      status: latest?.status ?? "unstarted",
      unstarted_reason: attempts.length === 0 && typeof latestUnstarted?.["reason"] === "string"
        ? (latestUnstarted["reason"] as string)
        : null,
      attempts,
    };
  });

  const bound = slots.flatMap((slot) => slot.attempts);
  const judged = bound.filter((t) => t.verdict !== null);
  const passed = judged.filter((t) => t.verdict === "pass").length;
  const failed = judged.length - passed;
  const invalidTrials = bound.filter((t) => t.verdict === null).length;
  const timeout = judged.filter((t) => t.status === "timeout_with_grade").length;
  const startedSlots = slots.filter((s) => s.attempts.length > 0).length;

  const cells: ExportCell[] = [];
  for (const slug of config.cases) {
    for (const arm of config.configurations) {
      const slotSet = slots.filter((s) => s.case === slug && s.configuration === arm.id);
      const attempts = slotSet.flatMap((s) => s.attempts);
      const cellJudged = attempts.filter((t) => t.verdict !== null);
      const cellPassed = cellJudged.filter((t) => t.verdict === "pass").length;
      const invariantMap = new Map<string, { passed: number; judged: number }>();
      for (const trial of cellJudged) {
        for (const inv of trial.per_invariant) {
          const entry = invariantMap.get(inv.id) ?? { passed: 0, judged: 0 };
          entry.judged += 1;
          if (inv.passed) entry.passed += 1;
          invariantMap.set(inv.id, entry);
        }
      }
      cells.push({
        case: slug,
        configuration: arm.id,
        planned: slotSet.length,
        started: slotSet.filter((s) => s.attempts.length > 0).length,
        unstarted: slotSet.filter((s) => s.attempts.length === 0).length,
        attempts: attempts.length,
        judged: cellJudged.length,
        passed: cellPassed,
        failed: cellJudged.length - cellPassed,
        timeout_with_grade: cellJudged.filter((t) => t.status === "timeout_with_grade").length,
        invalid: attempts.length - cellJudged.length,
        label: cellLabel(cellJudged.length, cellPassed),
        invariants: [...invariantMap.entries()]
          .map(([id, value]) => ({ id, ...value }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      });
    }
  }

  const observed = new Map<string, ExperimentExport["observed_configurations"][number]>();
  for (const trial of bound) {
    const key = trial.requested_configuration_id ?? "unknown";
    if (!observed.has(key)) {
      observed.set(key, {
        configuration_id: trial.observed_configuration_id,
        runtime: trial.observed_configuration?.runtime ?? null,
        model_requested: trial.observed_configuration?.model_requested ?? null,
        model_resolved: trial.observed_configuration?.model_resolved ?? null,
      });
    }
  }

  const usageObserved = judged.filter(
    (t) => t.usage?.observed === true && t.usage.input_tokens !== null && t.usage.output_tokens !== null,
  );
  const inputTotal = usageObserved.length === 0
    ? null
    : usageObserved.reduce((sum, t) => sum + (t.usage?.input_tokens ?? 0), 0);
  const outputTotal = usageObserved.length === 0
    ? null
    : usageObserved.reduce((sum, t) => sum + (t.usage?.output_tokens ?? 0), 0);
  const amounts = judged
    .filter((t) => t.cost?.kind === "reported" && t.cost.amount !== null && t.cost.currency !== null)
    .map((t) => ({
      amount: t.cost?.amount as number,
      currency: t.cost?.currency as string,
      source: t.cost?.source ?? null,
    }));
  const costReported = judged.filter((t) => t.cost?.kind === "reported").length;
  const costAbsent = judged.filter((t) => t.cost?.kind === "absent").length;
  const costUnknown = judged.length - costReported - costAbsent;

  const notes: string[] = [];
  if (!journalRead.ok) {
    for (const error of journalRead.errors) notes.push(`journal integrity: ${error}`);
  }
  if (extraTrials.length > 0) {
    notes.push(`${extraTrials.length} unbound trial(s) are diagnostic and excluded from measured counts`);
  }
  if (missingBoundEvidence > 0) {
    notes.push(
      `${missingBoundEvidence} journal-bound attempt(s) have no retained evidence directory; counted as invalid, not unstarted`,
    );
  }
  const plannedEvents = entries.filter((e) => e.kind === "planned");
  if (plannedEvents.length > 1) {
    notes.push(`${plannedEvents.length} planned events — the plan was regenerated; the latest is active`);
  }
  const attemptTrialIds = new Set(bound.map((trial) => trial.trial_id));
  const unrepresentedBindings = [...slotByTrialId.keys()].filter((trialId) => !attemptTrialIds.has(trialId)).length;
  const consistent =
    journalRead.ok &&
    startedSlots + (slots.length - startedSlots) === plan.slots.length &&
    judged.length + invalidTrials === bound.length &&
    unrepresentedBindings === 0;

  return {
    schema_version: 1,
    experiment: config.name,
    plan_digest: plan.plan_digest,
    config_digest: plan.config_digest,
    generated_from: {
      plan: evidencePath(root, planPath),
      journal: existsSync(journalFile) ? evidencePath(root, journalFile) : "(none)",
      trials_root: evidencePath(root, trialsRoot),
      retention_dir: config.retention.dir,
    },
    requested_configurations: plan.configurations.map((arm) => ({
      id: arm.id,
      digest: arm.digest,
      runtime: arm.runtime,
      model: arm.model,
      provider_endpoint: arm.provider_endpoint,
    })),
    observed_configurations: [...observed.values()],
    counts: {
      planned_slots: plan.slots.length,
      started_slots: startedSlots,
      judged_trials: judged.length,
      passed,
      failed,
      timeout_with_grade: timeout,
      invalid_trials: invalidTrials,
      unstarted_slots: plan.slots.length - startedSlots,
      extra_trials: extraTrials.length,
    },
    usage_coverage: {
      basis: "judged measured trials",
      observed_trials: usageObserved.length,
      missing_trials: judged.length - usageObserved.length,
      complete: judged.length > 0 && usageObserved.length === judged.length,
      input_tokens_total: inputTotal,
      output_tokens_total: outputTotal,
    },
    cost_coverage: {
      reported_trials: costReported,
      absent_trials: costAbsent,
      unknown_trials: costUnknown,
      amounts,
    },
    cells,
    slots,
    extra_trials: extraTrials,
    reconciliation: { consistent, notes },
    confounds: plan.confounds,
    visibility_limitations: plan.visibility_limitations,
  };
}

const shortDigest = (digest: string): string =>
  digest.startsWith("sha256:") ? `sha256:${digest.slice(7, 15)}…` : digest;

function ms(value: number | null): string {
  if (value === null) return "—";
  return value >= 60_000 ? `${(value / 60_000).toFixed(1)} min` : `${Math.round(value / 1000)} s`;
}

/** Renders a deterministic, sanitized markdown report from the export. */
export function renderBatchReport(report: ExperimentExport): string {
  const lines: string[] = [];
  const c = report.counts;
  lines.push(`# ${report.experiment} — pilot batch report`, "");
  lines.push(
    "Generated deterministically from the frozen plan, the append-only journal and retained",
    "trial records. No model, API or grader is called. Only opaque trial labels, enums,",
    "digests, counts and repo-relative paths appear below.",
    "",
    `- Plan: \`${report.generated_from.plan}\` \`${shortDigest(report.plan_digest)}\``,
    `- Config: \`${shortDigest(report.config_digest)}\``,
    `- Journal: \`${report.generated_from.journal}\``,
    `- Trials: \`${report.generated_from.trials_root}\``,
    "",
    "## Reconciliation",
    "",
    "| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    `| ${c.planned_slots} | ${c.started_slots} | ${c.judged_trials} | ${c.passed} | ${c.failed} | ${c.invalid_trials} | ${c.unstarted_slots} | ${c.extra_trials} |`,
    "",
    report.reconciliation.consistent
      ? "Started + unstarted = planned, and judged + invalid = measured attempts."
      : "**Totals do not reconcile** — inspect the journal and trial root before trusting this table.",
    ...report.reconciliation.notes.map((note) => `- ${note}`),
    "",
    "## Outcomes by case × configuration",
    "",
    "| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const cell of report.cells) {
    lines.push(
      `| ${cell.case} | ${cell.configuration} | ${cell.planned} | ${cell.started} | ${cell.unstarted} | ${cell.attempts} | ${cell.judged} | ${cell.passed} | ${cell.failed} | ${cell.timeout_with_grade} | ${cell.invalid} | ${cell.label} |`,
    );
  }

  const unstarted = report.slots.filter((slot) => slot.attempts.length === 0);
  if (unstarted.length > 0) {
    lines.push("", "Unstarted planned slots (with recorded reason):", "");
    for (const slot of unstarted) {
      lines.push(`- \`${slot.slot_id}\` — ${slot.unstarted_reason ?? "no reason recorded"}`);
    }
  }

  const invalid = report.slots.flatMap((slot) => slot.attempts).filter((t) => t.verdict === null);
  if (invalid.length > 0) {
    lines.push("", "Invalid/non-judged attempts (never in the pass denominator):", "");
    for (const trial of invalid) {
      lines.push(
        `- \`${trial.trial_label}\` — ${trial.case} × ${trial.requested_configuration_id ?? "?"}: ${trial.invalid_reason?.kind ?? trial.status} (${trial.invalid_reason?.reason ?? "no reason"})`,
      );
    }
  }

  lines.push("", "## Per-invariant outcomes", "");
  for (const cell of report.cells) {
    if (cell.invariants.length === 0) continue;
    lines.push(`### ${cell.case} × ${cell.configuration}`, "", "| invariant | passed / judged |", "| --- | --- |");
    for (const inv of cell.invariants) lines.push(`| ${inv.id} | ${inv.passed}/${inv.judged} |`);
    lines.push("");
  }

  lines.push("## Usage, cost, time and evidence coverage", "");
  lines.push(
    `Usage observed on ${report.usage_coverage.observed_trials}/${c.judged_trials} judged trials` +
      ` (missing ${report.usage_coverage.missing_trials}; totals cover observed trials only).`,
  );
  lines.push(
    `Input tokens total: ${report.usage_coverage.input_tokens_total ?? "unknown"}; ` +
      `output tokens total: ${report.usage_coverage.output_tokens_total ?? "unknown"}.`,
  );
  lines.push(
    `Cost: ${report.cost_coverage.reported_trials} reported, ${report.cost_coverage.absent_trials} absent, ` +
      `${report.cost_coverage.unknown_trials} unknown. Absent/unknown is not zero.`,
  );
  const durations = report.slots
    .flatMap((slot) => slot.attempts)
    .map((t) => t.elapsed_ms)
    .filter((v): v is number => v !== null);
  lines.push(
    `Elapsed phase time: ${durations.length === 0 ? "unknown" : `${ms(Math.min(...durations))}–${ms(Math.max(...durations))}`}.`,
    "",
  );
  for (const slot of report.slots) {
    for (const trial of slot.attempts) {
      lines.push(
        `- \`${trial.trial_label}\` (${slot.slot_id}, attempt ${trial.attempt_index}): ${trial.status}` +
          `; submission ${trial.submission?.status ?? "none"}${trial.submission?.digest !== null && trial.submission?.digest !== undefined ? ` \`${shortDigest(trial.submission.digest)}\`` : ""}` +
          `; evidence \`${trial.evidence.trial_dir}\``,
      );
    }
  }

  if (report.extra_trials.length > 0) {
    lines.push("", "## Diagnostic trials (not bound to a plan slot)", "");
    for (const trial of report.extra_trials) {
      lines.push(`- \`${trial.trial_label}\` — ${trial.status}; evidence \`${trial.evidence.trial_dir}\``);
    }
  }

  lines.push("", "## Models and confounds", "");
  for (const arm of report.requested_configurations) {
    lines.push(`- ${arm.id}: runtime \`${arm.runtime}\`, requested model \`${arm.model}\``);
  }
  for (const observed of report.observed_configurations) {
    lines.push(
      `- observed ${observed.configuration_id ?? "unbound"}: runtime \`${observed.runtime ?? "unobserved"}\`, ` +
        `requested \`${observed.model_requested ?? "unobserved"}\`, resolved \`${observed.model_resolved ?? "unobserved"}\``,
    );
  }
  for (const confound of report.confounds) lines.push(`- confound: ${confound}`);
  lines.push(`- visibility: ${report.visibility_limitations}`, "");

  lines.push(
    "## Reproduction",
    "",
    "```bash",
    "npm run experiment -- --config experiments/<name>.config.json --resume",
    "npm run export -- --config experiments/<name>.config.json",
    "npm run report -- --config experiments/<name>.config.json",
    "npm run trial -- --collect <trial-dir>   # regrade a frozen submission; never relaunches",
    "```",
    "",
    "## Reading this report",
    "",
    "- `judged` counts retained pass/fail grades; `invalid` counts attempts that cannot",
    "  support a model judgment, and `unstarted` counts planned slots with no attempt.",
    "  Neither invalid nor unstarted enters the pass denominator.",
    "- Missing usage or cost is reported as unknown/absent, never as zero spend.",
    "- Three repetitions are exploratory: labels describe this sample, not a population pass rate.",
    "- `timeout-with-grade` is a judged outcome the agent produced before the bound expired.",
    "- Model/resolved identity is `unobserved` when the runtime does not surface it; it is not inferred.",
    "",
  );
  return `${lines.join("\n")}\n`;
}
