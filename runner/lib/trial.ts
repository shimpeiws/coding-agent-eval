import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { prepareCase } from "../../scripts/lib/case-actions.js";
import { run } from "../../scripts/lib/exec.js";
import { gradeWorkspace } from "../../scripts/lib/grade.js";
import { loadCase } from "../../scripts/lib/case-manifest.js";
import { outDir as repoOutDir, repoRoot } from "../../scripts/lib/paths.js";
import { spawnManaged, type ManagedRunResult } from "./proc.js";
import { manifestOfDir, reconstructSubmission } from "./reconstruct.js";
import { buildSeedRepo } from "./seed.js";
import { listRunIds, readJsonFile, scaffoldYuureiProject } from "./yuurei.js";
import { cellDirectives, writeFixtureRuntime, type CellDirectives } from "./fixture.js";
import { canonicalizeCost, canonicalizeUsage, type CanonicalUsage, type CostRecord } from "./usage.js";
import {
  AMBIENT_CACHE,
  CREDENTIAL_BRIDGE_FLAGS,
  loadTrialConfig,
  type TrialConfig,
} from "./trial-config.js";

/** Yuurei release the runner is proven against (declared devDependency). */
export const YUUREI_PIN = "1.3.0";

/**
 * Residual-visibility note every trial record and experiment summary carries
 * (spike decision #7): level0/level1 isolate configuration and environment
 * only, so omitting this would overstate the sandbox downstream.
 */
export const ISOLATION_RESIDUAL_NOTE =
  "yuurei level0/level1 isolate configuration and environment only — " +
  "maintainer-only host paths remained readable from inside the cell " +
  "(docs/yuurei-spike.md §4).";

export type TrialErrorKind =
  | "usage_error"
  | "config_error"
  | "preparation_error"
  | "launch_error"
  | "record_error"
  | "collection_incomplete"
  | "interrupted";

export class TrialError extends Error {
  constructor(
    public readonly kind: TrialErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "TrialError";
  }
}

export type PhaseName = "preparation" | "execution" | "submission" | "grading" | "finalization";
export const PHASE_NAMES: PhaseName[] = ["preparation", "execution", "submission", "grading", "finalization"];

export type PhaseStateValue = "pending" | "running" | "done" | "failed" | "skipped" | "interrupted";

export interface PhaseState {
  state: PhaseStateValue;
  started_at: string | null;
  elapsed_ms: number | null;
  detail: string | null;
}

/** The immutable record persisted before launch; never rewritten. */
export interface RequestedTrial {
  schema_version: 1;
  trial_id: string;
  recorded_at: string;
  case: {
    slug: string;
    /** `git rev-parse HEAD` of this repository at request time. */
    eval_head: string;
    /** Whether `cases/<slug>` had uncommitted changes at request time. */
    eval_dirty: boolean;
    /** sha256 tree digest over `cases/<slug>` (workspace + grader + task). */
    case_tree_digest: string;
    /** sha256 tree digest over the grader directory — the grader version identity. */
    grader_tree_digest: string;
    task_sha256: string;
    task_bytes: number;
  };
  seed: {
    commit: string;
    /** sha256 over the sorted path:digest:mode manifest of seeded files. */
    files_digest: string;
    file_count: number;
  };
  config_digest: string;
  /** Config path as handed on the command line (maintainer-side record). */
  config_path: string;
  runtime: {
    kind: TrialConfig["runtime"];
    profile: string;
    requested_model: string | null;
    /** Names only — credential values are never recorded anywhere. */
    forward_env: string[];
    /** The auth-file bridge handed to `yuurei run`, or null for env-only auth. */
    credential_bridge: TrialConfig["credential_bridge"];
    fixture: boolean;
  };
  versions: {
    node: string;
    npm: string | null;
    yuurei: string;
    runtime_cli: string | null;
  };
  limits: {
    agent_timeout_ms: number | null;
    collect_timeout_ms: number;
    isolation: string;
  };
  /** Resolved dependency route, recorded so a restarted controller regrades under the same cache. */
  install: {
    /** Absolute cache dir, or null when the ambient npm cache was used. */
    npm_cache: string | null;
  };
  task_delivery: {
    /** Path of the task file inside the trial's yuurei project. */
    file: string;
    sha256: string;
    bytes: number;
    wrapper: "verbatim";
  };
}

export interface RealizedRun {
  yuurei_run_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  execution: {
    exit_code: number | null;
    signal: string | null;
    duration_ms: number | null;
    timed_out: boolean;
  } | null;
  model: {
    requested: string | null;
    resolved: string | null;
    resolved_reason: string | null;
    /** True when the observed model differs from the requested one. */
    fallback: boolean;
  };
  runtime: { id: string | null; version: string | null };
  profile: { name: string | null; digest: string | null };
  task_digest: string | null;
  seed_head: string | null;
  baseline_materialized_digest: string | null;
  isolation: { strategy: string | null; verified: boolean | null };
  /** Wrapper exit code — never the runtime verdict on its own. */
  cli_exit: number | null;
}

export interface SubmissionRecord {
  status: "frozen" | "incomplete" | "absent";
  /** Trial-relative path of the frozen tree when frozen. */
  dir: string | null;
  files: number;
  /** sha256 tree digest of the frozen submission. */
  digest: string | null;
  reason: string | null;
  frozen_at: string | null;
}

export interface GradeEntry {
  seq: number;
  graded_at: string;
  outcome: string;
  /** Trial-relative path of the preserved grader report. */
  report_file: string;
  /** Grader version identity this report was produced under. */
  grader_tree_digest: string;
  /** Frozen submission digest this report judged. */
  submission_digest: string;
  invariants: { id: string; passed: boolean }[];
  reasons: string[];
  duration_ms: number;
}

export interface TrialErrorEntry {
  phase: PhaseName | null;
  kind: TrialErrorKind;
  message: string;
  at: string;
}

export interface TrialRecord {
  schema_version: 1;
  trial_id: string;
  /** Opaque label for sanitized summaries (`trial-<sha256(trial_id)[:12]>`). */
  label: string;
  case: string;
  created_at: string;
  phases: Record<PhaseName, PhaseState>;
  realized: RealizedRun | null;
  submission: SubmissionRecord | null;
  usage: CanonicalUsage | null;
  cost: CostRecord | null;
  transcript: {
    truncated_paths: string[];
    result_recorded: boolean;
  };
  diagnostics: string[];
  grades: GradeEntry[];
  errors: TrialErrorEntry[];
  isolation_residual_visibility: string;
}

export interface TrialSummary {
  trial_id: string;
  trial_dir: string;
  phases: TrialRecord["phases"];
  submission: SubmissionRecord | null;
  grades: GradeEntry[];
  errors: TrialErrorEntry[];
}

export const TRIAL_ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
/** The single run name inside each trial-owned yuurei project. */
const RUN_NAME = "trial";

function sha256Hex(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** sha256 tree digest over a directory's regular files (sorted path:digest:mode). */
export function treeDigest(dir: string): string {
  const manifest = manifestOfDir(dir);
  const lines = [...manifest.entries()].map(([rel, entry]) => `${rel}:${entry.digest}:${entry.mode}`);
  return `sha256:${sha256Hex(lines.join("\n"))}`;
}

/** Opaque label used in sanitized (trackable) summaries; the mapping stays local under out/. */
export function trialLabel(trialId: string): string {
  return `trial-${sha256Hex(trialId).slice(0, 12)}`;
}

/** Crash-safe record write: temp sibling + rename, never a torn JSON file. */
function writeJsonAtomic(file: string, value: unknown): void {
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(tmp, file);
}

function freshPhases(): Record<PhaseName, PhaseState> {
  return Object.fromEntries(
    PHASE_NAMES.map((name) => [name, { state: "pending", started_at: null, elapsed_ms: null, detail: null }]),
  ) as Record<PhaseName, PhaseState>;
}

class PhaseTracker {
  private current: PhaseName | null = null;

  constructor(
    private readonly record: TrialRecord,
    private readonly file: string,
  ) {}

  private save(): void {
    writeJsonAtomic(this.file, this.record);
  }

  begin(name: PhaseName): void {
    this.current = name;
    this.record.phases[name] = { state: "running", started_at: new Date().toISOString(), elapsed_ms: null, detail: null };
    this.save();
  }

  private finish(name: PhaseName, state: PhaseStateValue, detail: string | null): void {
    const phase = this.record.phases[name];
    phase.state = state;
    phase.detail = detail;
    phase.elapsed_ms = phase.started_at === null ? null : Date.now() - Date.parse(phase.started_at);
    if (this.current === name) this.current = null;
    this.save();
  }

  done(name: PhaseName, detail: string | null = null): void {
    this.finish(name, "done", detail);
  }

  fail(name: PhaseName, detail: string): void {
    this.finish(name, "failed", detail);
  }

  skip(name: PhaseName, detail: string): void {
    this.finish(name, "skipped", detail);
  }

  /**
   * Marks the in-flight phase interrupted (after an abort), and every phase
   * still pending as skipped — the record must explain the whole pipeline.
   */
  interrupted(): void {
    if (this.current !== null) this.finish(this.current, "interrupted", "controller aborted");
    for (const name of PHASE_NAMES) {
      if (this.record.phases[name].state === "pending") this.record.phases[name].state = "skipped";
    }
    this.save();
  }
}

/** Live read of the signal — a helper so property narrowing cannot freeze `.aborted` at a stale value. */
function abortedNow(signal: AbortSignal | undefined): boolean {
  return signal?.aborted ?? false;
}

function assertTrialId(trialId: string): void {
  if (!TRIAL_ID_SHAPE.test(trialId)) {
    throw new TrialError("usage_error", `trial id "${trialId}" must match ${TRIAL_ID_SHAPE}`);
  }
}

interface ResolvedCache {
  /** Absolute path seeded into the cell's `.npmrc`. */
  seedPath: string;
  /**
   * Install option for host-side installs — the exact `cacheDir` convention
   * shared by prepareCase and gradeWorkspace: a path, or null for the ambient
   * npm default cache.
   */
  installCache: string | null;
  /** Recorded in the requested trial: the path, or null for ambient. */
  recorded: string | null;
}

function resolveNpmCache(root: string, config: TrialConfig): ResolvedCache {
  if (config.npm_cache !== AMBIENT_CACHE) {
    const resolved = path.resolve(root, config.npm_cache);
    return { seedPath: resolved, installCache: resolved, recorded: resolved };
  }
  // Ambient: the npm default cache a `npm ci`-warmed checkout already fills.
  const probe = run("npm", ["config", "get", "cache"]);
  const dir = probe.ok ? probe.stdout.trim() : "";
  if (dir === "") {
    throw new TrialError("config_error", `npm_cache "ambient" but "npm config get cache" returned nothing`);
  }
  return { seedPath: dir, installCache: null, recorded: null };
}

function binaryForRuntime(runtime: TrialConfig["runtime"]): string {
  return runtime === "claude-code" ? "claude" : runtime;
}

/** codex cell config: workspace-write sandbox, never-prompt approvals. */
const CODEX_CELL_CONFIG_TOML = 'sandbox_mode = "workspace-write"\napproval_policy = "never"\n';

/**
 * The exact `yuurei run` argv for a config — extracted so the credential-
 * bridge flag is a testable pure mapping rather than a hidden side effect.
 */
export function yuureiRunArgs(config: TrialConfig, seedDir: string): string[] {
  const args = ["run", RUN_NAME, "--seed-repo", seedDir];
  if (config.credential_bridge !== null) args.push(CREDENTIAL_BRIDGE_FLAGS[config.credential_bridge]);
  args.push("--json");
  return args;
}

function cliVersion(command: string): string | null {
  const result = run(command, ["--version"]);
  if (!result.ok) return null;
  const first = result.stdout.trim().split("\n")[0];
  return first === undefined || first === "" ? null : first.trim();
}

/** Minimal structural check of a trace.json the runner will trust. */
function traceProblems(trace: Record<string, unknown>, runId: string): string[] {
  const problems: string[] = [];
  if (trace["run_id"] !== runId) {
    problems.push(`trace.run_id ${String(trace["run_id"])} does not match run directory ${runId}`);
  }
  if (typeof trace["schema_version"] !== "string") problems.push("trace has no schema_version");
  const execution = trace["execution"];
  if (typeof execution !== "object" || execution === null) problems.push("trace has no execution record");
  if (typeof trace["started_at"] !== "string" || typeof trace["finished_at"] !== "string") {
    problems.push("trace has no start/finish timestamps");
  }
  return problems;
}

interface CorrelatedRun {
  runId: string;
  runDir: string;
  trace: Record<string, unknown>;
}

/**
 * Correlates the invoked `yuurei run` with its on-disk record. Fails
 * explicitly on every ambiguity — never infers a run from unrelated output:
 * zero or multiple new run directories, a missing/malformed trace, or a
 * trace whose run_id does not match its directory are all record errors.
 */
function correlateRun(projectDir: string, before: Set<string>, outcome: ManagedRunResult): CorrelatedRun {
  const runsDir = path.join(projectDir, ".yuurei", "runs");
  const created = [...listRunIds(runsDir)].filter((id) => !before.has(id));
  if (created.length === 0) {
    throw new TrialError(
      "record_error",
      `no run directory was created under ${runsDir} (cli exit ${outcome.status ?? "signal " + outcome.signal}): ` +
        `${outcome.stderr.trim().split("\n")[0] ?? "no stderr"}`,
    );
  }
  if (created.length > 1) {
    throw new TrialError("record_error", `ambiguous: ${created.length} new run directories: ${created.join(", ")}`);
  }
  const runId = created[0] as string;
  const runDir = path.join(runsDir, runId);
  const trace = readJsonFile<Record<string, unknown>>(path.join(runDir, "trace.json"));
  if (trace === undefined) {
    throw new TrialError("record_error", `run ${runId} has no readable trace.json`);
  }
  const problems = traceProblems(trace, runId);
  if (problems.length > 0) {
    throw new TrialError("record_error", `run ${runId} trace is malformed: ${problems.join("; ")}`);
  }
  return { runId, runDir, trace };
}

/**
 * Populate usage/cost/diagnostics/transcript from a correlated (or adopted)
 * run's trace + artifacts. Shared by the launch path and the uncorrelated-
 * run adoption path so a recovered trial records the same facts a live one
 * does (#38 review).
 */
function recordTraceFacts(
  record: TrialRecord,
  trace: Record<string, unknown>,
  runDir: string,
): void {
  record.usage = canonicalizeUsage(
    (trace["usage"] ?? undefined) as Record<string, unknown> | undefined,
  );
  record.cost = canonicalizeCost(trace["cost"]);
  const diagnostics = trace["diagnostics"];
  record.diagnostics = Array.isArray(diagnostics)
    ? diagnostics.filter((d): d is string => typeof d === "string")
    : [];
  const artifactsJson = readJsonFile<unknown>(path.join(runDir, "artifacts.json"));
  const artifacts =
    artifactsJson !== null && typeof artifactsJson === "object" && Array.isArray((artifactsJson as { artifacts?: unknown }).artifacts)
      ? ((artifactsJson as { artifacts: { path?: unknown; truncated?: unknown }[] }).artifacts)
      : [];
  record.transcript = {
    truncated_paths: artifacts
      .filter((a) => a !== null && typeof a === "object" && typeof a.path === "string" && a.truncated === true)
      .map((a) => (a as { path: string }).path),
    result_recorded: existsSync(path.join(runDir, "result.txt")),
  };
}

function realizedFromTrace(trace: Record<string, unknown>, cliExit: number | null): RealizedRun {
  const execution = (trace["execution"] ?? {}) as Record<string, unknown>;
  const model = (trace["model"] ?? {}) as Record<string, unknown>;
  const runtime = (trace["runtime"] ?? {}) as Record<string, unknown>;
  const profile = (trace["profile"] ?? {}) as Record<string, unknown>;
  const task = (trace["task"] ?? {}) as Record<string, unknown>;
  const seed = (trace["seed"] ?? {}) as Record<string, unknown>;
  const baseline = (seed["baseline"] ?? {}) as Record<string, unknown>;
  const isolation = (trace["isolation"] ?? {}) as Record<string, unknown>;
  const requested = typeof model["requested"] === "string" ? model["requested"] : null;
  const resolved = typeof model["resolved"] === "string" ? model["resolved"] : null;
  return {
    yuurei_run_id: typeof trace["run_id"] === "string" ? trace["run_id"] : null,
    started_at: typeof trace["started_at"] === "string" ? trace["started_at"] : null,
    finished_at: typeof trace["finished_at"] === "string" ? trace["finished_at"] : null,
    execution: {
      exit_code: typeof execution["exit_code"] === "number" ? execution["exit_code"] : null,
      signal: typeof execution["signal"] === "string" ? execution["signal"] : null,
      duration_ms: typeof execution["duration_ms"] === "number" ? execution["duration_ms"] : null,
      timed_out: execution["timed_out"] === true,
    },
    // A resolved model differing from the request is an explicit fallback,
    // never silently relabeled as the requested model.
    model: {
      requested,
      resolved,
      resolved_reason: typeof model["resolved_reason"] === "string" ? model["resolved_reason"] : null,
      fallback: requested !== null && resolved !== null && resolved !== requested,
    },
    runtime: {
      id: typeof runtime["id"] === "string" ? runtime["id"] : null,
      version: typeof runtime["version"] === "string" ? runtime["version"] : null,
    },
    profile: {
      name: typeof profile["name"] === "string" ? profile["name"] : null,
      digest: typeof profile["digest"] === "string" ? profile["digest"] : null,
    },
    task_digest: typeof task["digest"] === "string" ? task["digest"] : null,
    seed_head: typeof seed["head"] === "string" ? seed["head"] : null,
    baseline_materialized_digest:
      typeof baseline["materialized_digest"] === "string" ? baseline["materialized_digest"] : null,
    isolation: {
      strategy: typeof isolation["strategy"] === "string" ? isolation["strategy"] : null,
      verified: typeof isolation["verified"] === "boolean" ? isolation["verified"] : null,
    },
    cli_exit: cliExit,
  };
}

interface TrialLayout {
  trialDir: string;
  recordFile: string;
  requestFile: string;
  preparedDir: string;
  seedDir: string;
  projectDir: string;
  fixtureDir: string;
  submissionDir: string;
  gradesDir: string;
  evidenceManifestFile: string;
}

function layout(trialDir: string): TrialLayout {
  return {
    trialDir,
    recordFile: path.join(trialDir, "trial.json"),
    requestFile: path.join(trialDir, "request.json"),
    preparedDir: path.join(trialDir, "prepared"),
    seedDir: path.join(trialDir, "seed"),
    projectDir: path.join(trialDir, "project"),
    fixtureDir: path.join(trialDir, "fixture"),
    submissionDir: path.join(trialDir, "submission"),
    gradesDir: path.join(trialDir, "grades"),
    evidenceManifestFile: path.join(trialDir, "evidence-manifest.json"),
  };
}

export function trialDirFor(root: string, outBase: string | undefined, trialId: string): string {
  const base = outBase ?? path.join(repoOutDir(root), "trials");
  // The trial dir must be absolute: paths derived from it (--seed-repo,
  // the .npmrc cache) are resolved by yuurei against the *project* dir,
  // not against the caller's cwd.
  return path.resolve(base, trialId);
}

function loadRecord(file: string): TrialRecord {
  const parsed = readJsonFile<TrialRecord>(file);
  if (
    parsed === undefined ||
    parsed.schema_version !== 1 ||
    typeof parsed.trial_id !== "string" ||
    typeof parsed.phases !== "object" ||
    parsed.phases === null ||
    !Array.isArray(parsed.grades)
  ) {
    throw new TrialError("record_error", `${file} is missing or malformed`);
  }
  return parsed;
}

function loadRequest(file: string): RequestedTrial {
  const parsed = readJsonFile<RequestedTrial>(file);
  if (parsed === undefined || parsed.schema_version !== 1 || typeof parsed.trial_id !== "string") {
    throw new TrialError("record_error", `${file} is missing or malformed`);
  }
  return parsed;
}

export interface PlanTrialResult {
  valid: boolean;
  errors: string[];
  slug: string;
  trial_id: string;
  trial_dir: string;
  config_digest: string | null;
  yuurei_version: string | null;
  npm_cache: string | null;
  would_run: PhaseName[];
}

/**
 * Dry-run preflight: everything resolvable without touching the runtime —
 * config validity, case presence, trial-id availability, the yuurei pin, and
 * the npm cache route. Writes nothing.
 */
export function planTrial(options: {
  configPath: string;
  slug: string;
  trialId: string;
  outDir?: string;
  root?: string;
}): PlanTrialResult {
  const root = options.root ?? repoRoot();
  const errors: string[] = [];
  let config: TrialConfig | undefined;
  let configDigest: string | null = null;
  try {
    const loaded = loadTrialConfig(options.configPath);
    config = loaded.config;
    configDigest = loaded.digest;
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  try {
    assertTrialId(options.trialId);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  try {
    loadCase(options.slug, root);
  } catch (error) {
    errors.push(`case "${options.slug}": ${error instanceof Error ? error.message : String(error)}`);
  }
  const trialDir = trialDirFor(root, options.outDir, options.trialId);
  if (existsSync(trialDir)) {
    errors.push(`trial directory already exists: ${trialDir} (a trial id launches at most once)`);
  }
  const yuureiVersion = run("yuurei", ["--version"]).stdout.trim();
  const match = /^yuurei\/(\S+)/.exec(yuureiVersion);
  if (match === null || match[1] !== YUUREI_PIN) {
    errors.push(`yuurei/${YUUREI_PIN} required (the declared devDependency); resolved: ${yuureiVersion || "none"}`);
  }
  if (config !== undefined && !existsSync(path.resolve(root, config.npm_cache)) && config.npm_cache !== AMBIENT_CACHE) {
    errors.push(`npm_cache does not exist: ${config.npm_cache}`);
  }
  return {
    valid: errors.length === 0,
    errors,
    slug: options.slug,
    trial_id: options.trialId,
    trial_dir: trialDir,
    config_digest: configDigest,
    yuurei_version: yuureiVersion || null,
    npm_cache: config?.npm_cache ?? null,
    would_run: PHASE_NAMES,
  };
}

function gradeOnce(
  slug: string,
  submissionDir: string,
  dirs: TrialLayout,
  root: string,
  installCache: string | null,
  record: TrialRecord,
  deadlineEpochMs: number,
): GradeEntry {
  const seq = record.grades.length + 1;
  const submissionDigest = treeDigest(submissionDir);
  const graderTreeDigest = treeDigest(path.join(root, "cases", slug, "grader"));
  const started = Date.now();
  const report = gradeWorkspace(slug, submissionDir, {
    root,
    out: dirs.gradesDir,
    // The trial label namespaces the scratch dir: two trials grading the same
    // case at once can never collide on `<slug>-grade-t<seq>-<ts>`.
    label: `t${seq}-${record.label}`,
    cacheDir: installCache,
    deadlineEpochMs,
  });
  return {
    seq,
    graded_at: new Date().toISOString(),
    outcome: report.outcome,
    report_file: path.relative(dirs.trialDir, report.report_path),
    grader_tree_digest: graderTreeDigest,
    submission_digest: submissionDigest,
    invariants: report.invariants.map((i) => ({ id: i.id, passed: i.passed })),
    reasons: report.reasons,
    duration_ms: Date.now() - started,
  };
}

/**
 * Attests the retained bytes under the trial directory. The live state file
 * (trial.json) and this manifest itself are listed as mutable, not digested:
 * the manifest is written before the record's final flush, so a digest of it
 * would attest a stale snapshot.
 */
function writeEvidenceManifest(dirs: TrialLayout): void {
  const MUTABLE = new Set(["trial.json", "evidence-manifest.json"]);
  const files: Record<string, { sha256: string; bytes: number }> = {};
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(dirs.trialDir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const full = path.join(dirs.trialDir, child);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && !MUTABLE.has(child) && !child.includes(".tmp-")) {
        files[child] = { sha256: `sha256:${sha256Hex(readFileSync(full))}`, bytes: statSync(full).size };
      }
    }
  };
  if (existsSync(dirs.trialDir)) walk("");
  writeJsonAtomic(dirs.evidenceManifestFile, { schema_version: 1, mutable_files: [...MUTABLE], files });
}

/**
 * Reconstructs (or accepts the already-frozen) submission and grades it.
 * Shared by execute and by `collect`: collect never launches the agent, so
 * this is the only phase sequence a restarted controller runs.
 */
function reconstructAndGrade(options: {
  slug: string;
  dirs: TrialLayout;
  seedDir: string;
  seedHead: string;
  runDir: string | undefined;
  installCache: string | null;
  root: string;
  record: TrialRecord;
  phases: PhaseTracker;
  /** Enforced bound on collect work — the recorded limit is real, not advisory. */
  collectTimeoutMs: number;
  signal?: AbortSignal;
}): void {
  const { record, phases, dirs, slug, root, installCache } = options;
  const deadline = Date.now() + options.collectTimeoutMs;

  phases.begin("submission");
  let frozen = false;
  if (existsSync(dirs.submissionDir) && record.submission?.status === "frozen") {
    frozen = true;
    phases.done("submission", "already frozen; reusing submission/");
  } else if (options.runDir !== undefined && existsSync(options.runDir)) {
    const result = reconstructSubmission({
      runDir: options.runDir,
      seedDir: options.seedDir,
      baselineRef: options.seedHead,
      outDir: dirs.submissionDir,
    });
    if (result.status === "reconstructed") {
      frozen = true;
      record.submission = {
        status: "frozen",
        dir: path.relative(dirs.trialDir, dirs.submissionDir),
        files: result.files,
        digest: treeDigest(dirs.submissionDir),
        reason: null,
        frozen_at: new Date().toISOString(),
      };
      phases.done("submission", `frozen: ${result.files} file(s), ${result.baselineVerified} baseline file(s) verified`);
    } else {
      record.submission = {
        status: "incomplete",
        dir: null,
        files: 0,
        digest: null,
        reason: result.reason,
        frozen_at: null,
      };
      phases.fail("submission", result.reason);
    }
  } else {
    record.submission = {
      status: "absent",
      dir: null,
      files: 0,
      digest: null,
      reason: "no run directory was correlated, so there is no submission to recover",
      frozen_at: null,
    };
    phases.fail("submission", record.submission.reason ?? "no submission");
  }

  if (abortedNow(options.signal)) throw new TrialError("interrupted", "controller aborted during collection");

  phases.begin("grading");
  if (frozen && Date.now() >= deadline) {
    const message = `collect deadline (collect_timeout_ms=${options.collectTimeoutMs}) expired before grading`;
    record.errors.push({ phase: "grading", kind: "collection_incomplete", message, at: new Date().toISOString() });
    phases.fail("grading", message);
  } else if (frozen) {
    const entry = gradeOnce(slug, dirs.submissionDir, dirs, root, installCache, record, deadline);
    record.grades.push(entry);
    phases.done("grading", `grade ${entry.seq}: ${entry.outcome}`);
  } else {
    phases.skip("grading", "no complete submission — incomplete collection yields no fair judgment");
  }
}

export interface RunTrialOptions {
  configPath: string;
  slug: string;
  trialId: string;
  outDir?: string;
  root?: string;
  /** AbortSignal the CLI wires to SIGINT/SIGTERM. */
  signal?: AbortSignal;
  /** Fixture stub sources; default <root>/runner/fixtures. */
  fixtureSourceDir?: string;
}

/**
 * Executes one trial end to end: prepare -> seed -> launch -> collect ->
 * reconstruct -> grade. The requested-trial record is persisted before launch
 * and never rewritten; realized identities land in trial.json afterwards.
 *
 * A trial id is single-use: the trial directory existing at all refuses the
 * launch. Post-launch work is resumable through collectTrial, which never
 * invokes the runtime again.
 */
export async function runTrial(options: RunTrialOptions): Promise<TrialSummary> {
  const root = options.root ?? repoRoot();
  assertTrialId(options.trialId);
  let loaded: ReturnType<typeof loadTrialConfig>;
  try {
    loaded = loadTrialConfig(options.configPath);
  } catch (error) {
    throw new TrialError("config_error", error instanceof Error ? error.message : String(error));
  }
  const { config, digest: configDigest } = loaded;
  const trialDir = trialDirFor(root, options.outDir, options.trialId);
  // The trial dir's atomic creation is the single-use gate — a check-then-
  // create race would let two processes launch the same trial id (and pay for
  // two agent runs). EEXIST from a non-recursive mkdir is the refusal.
  mkdirSync(path.dirname(trialDir), { recursive: true });
  try {
    mkdirSync(trialDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new TrialError(
        "usage_error",
        `trial directory already exists: ${trialDir} — a trial id launches at most once; use --collect to regrade or resume it`,
      );
    }
    throw error;
  }
  const dirs = layout(trialDir);
  mkdirSync(dirs.gradesDir, { recursive: true });

  const record: TrialRecord = {
    schema_version: 1,
    trial_id: options.trialId,
    label: trialLabel(options.trialId),
    case: options.slug,
    created_at: new Date().toISOString(),
    phases: freshPhases(),
    realized: null,
    submission: null,
    usage: null,
    cost: null,
    transcript: { truncated_paths: [], result_recorded: false },
    diagnostics: [],
    grades: [],
    errors: [],
    isolation_residual_visibility: ISOLATION_RESIDUAL_NOTE,
  };
  const phases = new PhaseTracker(record, dirs.recordFile);
  const noteError = (kind: TrialErrorKind, error: unknown, phase: PhaseName | null): void => {
    record.errors.push({
      phase,
      kind,
      message: error instanceof Error ? error.message : String(error),
      at: new Date().toISOString(),
    });
  };

  try {
    // ---- preparation -----------------------------------------------------
    phases.begin("preparation");
    const cache = resolveNpmCache(root, config);
    const prepared = prepareCase(options.slug, {
      root,
      out: dirs.preparedDir,
      cacheDir: cache.installCache,
    });
    if (!prepared.install.ok) {
      throw new TrialError(
        "preparation_error",
        `workspace install failed for ${options.slug}: ${prepared.install.stderr.trim().split("\n")[0] ?? ""}`,
      );
    }
    if (prepared.findings.length > 0) {
      throw new TrialError(
        "preparation_error",
        `prepared workspace failed isolation scan: ${prepared.findings.map((f) => `${f.path}: ${f.reason}`).join("; ")}`,
      );
    }

    // Fresh seed per trial: the agent-visible files plus an .npmrc that pins
    // the offline dependency cache inside the cell (the spike's proven
    // bootstrap route — no hidden network fallback).
    const seed = buildSeedRepo(prepared.repoDir, dirs.seedDir, {
      extraFiles: {
        ".npmrc": `cache=${cache.seedPath}\noffline=true\naudit=false\nfund=false\nignore-scripts=true\n`,
      },
    });
    if (seed.findings.length > 0) {
      throw new TrialError(
        "preparation_error",
        `seed isolation scan failed: ${seed.findings.map((f) => `${f.path}: ${f.reason}`).join("; ")}`,
      );
    }

    const taskBytes = readFileSync(prepared.taskPath);
    const caseTree = treeDigest(path.join(root, "cases", options.slug));
    const graderTree = treeDigest(path.join(root, "cases", options.slug, "grader"));
    const gitHead = run("git", ["-C", root, "rev-parse", "HEAD"]);
    const dirty = run("git", ["-C", root, "status", "--porcelain", "--", `cases/${options.slug}`]);
    const taskFile = path.join(dirs.projectDir, ".yuurei", "tasks", `${RUN_NAME}.md`);
    scaffoldYuureiProject({
      projectDir: dirs.projectDir,
      profiles: [
        {
          name: config.profile,
          runtime: config.runtime,
          // codex exec defaults to a read-only workspace with approval
          // prompts a non-interactive run can never answer (#52): the
          // agent reads but cannot edit. The materialized config.toml
          // grants the least access the protocol needs — write inside
          // the seeded workspace, without asking.
          ...(config.runtime === "codex"
            ? { configFiles: { "config.toml": CODEX_CELL_CONFIG_TOML } }
            : config.runtime === "claude-code"
              ? { configFiles: { "settings.json": JSON.stringify({ permissions: { defaultMode: "acceptEdits", allow: ["Bash(npm *)"] } }) + "\n" } }
              : {}),
        },
      ],
      // The task document is the case's TASK.md verbatim — a fixed, recorded
      // delivery wrapper; its bytes are attested in the requested record.
      tasks: { [RUN_NAME]: taskBytes.toString("utf8") },
      runs: [
        {
          name: RUN_NAME,
          profile: config.profile,
          task: RUN_NAME,
          ...(config.model !== null ? { model: config.model } : {}),
          ...(config.agent_timeout_ms !== null ? { timeout: config.agent_timeout_ms } : {}),
          isolation: config.isolation,
        },
      ],
    });

    let fixtureBinDir: string | undefined;
    if (config.fixture !== undefined) {
      fixtureBinDir = writeFixtureRuntime({
        dir: dirs.fixtureDir,
        fixtureSourceDir: options.fixtureSourceDir ?? path.join(root, "runner", "fixtures"),
        directives: cellDirectives(config.fixture.directives as CellDirectives),
      }).binDir;
    }

    const yuureiVersion = run("yuurei", ["--version"]).stdout.trim();
    const yuureiMatch = /^yuurei\/(\S+)/.exec(yuureiVersion);
    if (yuureiMatch === null || yuureiMatch[1] !== YUUREI_PIN) {
      throw new TrialError(
        "preparation_error",
        `yuurei/${YUUREI_PIN} required; resolved: ${yuureiVersion || "none"}`,
      );
    }
    const runtimeBin = binaryForRuntime(config.runtime);
    const runtimeCli = cliVersion(
      fixtureBinDir !== undefined ? path.join(fixtureBinDir, runtimeBin) : runtimeBin,
    );

    const requested: RequestedTrial = {
      schema_version: 1,
      trial_id: options.trialId,
      recorded_at: new Date().toISOString(),
      case: {
        slug: options.slug,
        eval_head: gitHead.ok ? gitHead.stdout.trim() : "unknown",
        eval_dirty: dirty.ok && dirty.stdout.trim().length > 0,
        case_tree_digest: caseTree,
        grader_tree_digest: graderTree,
        task_sha256: `sha256:${sha256Hex(taskBytes)}`,
        task_bytes: taskBytes.byteLength,
      },
      seed: {
        commit: seed.head,
        files_digest: `sha256:${sha256Hex(seed.manifest.join("\n"))}`,
        file_count: seed.trackedPaths.length,
      },
      config_digest: configDigest,
      config_path: options.configPath,
      runtime: {
        kind: config.runtime,
        profile: config.profile,
        requested_model: config.model,
        forward_env: config.forward_env,
        credential_bridge: config.credential_bridge,
        fixture: config.fixture !== undefined,
      },
      versions: {
        node: process.version,
        npm: cliVersion("npm"),
        yuurei: yuureiVersion,
        runtime_cli: runtimeCli,
      },
      limits: {
        agent_timeout_ms: config.agent_timeout_ms,
        collect_timeout_ms: config.collect_timeout_ms,
        isolation: config.isolation,
      },
      install: { npm_cache: cache.recorded },
      task_delivery: {
        file: path.relative(dirs.trialDir, taskFile),
        sha256: `sha256:${sha256Hex(readFileSync(taskFile))}`,
        bytes: statSync(taskFile).size,
        wrapper: "verbatim",
      },
    };
    // The immutable requested record lands before launch; trial.json starts
    // tracking realized state only after this point.
    writeJsonAtomic(dirs.requestFile, requested);
    phases.done("preparation", `seed ${seed.head.slice(0, 12)}, ${seed.trackedPaths.length} files`);

    if (abortedNow(options.signal)) throw new TrialError("interrupted", "aborted before launch");

    // ---- execution --------------------------------------------------------
    phases.begin("execution");
    const runsDir = path.join(dirs.projectDir, ".yuurei", "runs");
    const before = listRunIds(runsDir);
    // Scrubbed environment: PATH (+ fixture bin), HOME, and only the declared
    // forward_env names — ambient maintainer credentials never reach the cell
    // unless the config names them, and only the names are recorded.
    const childEnv: Record<string, string> = {
      PATH:
        fixtureBinDir !== undefined
          ? `${fixtureBinDir}${path.delimiter}${process.env["PATH"] ?? ""}`
          : (process.env["PATH"] ?? ""),
      TZ: "UTC",
      CI: "1",
    };
    if (process.env["HOME"] !== undefined) childEnv["HOME"] = process.env["HOME"];
    for (const name of config.forward_env) {
      const value = process.env[name];
      if (value !== undefined) childEnv[name] = value;
    }
    const wrapperBoundMs =
      config.agent_timeout_ms === null ? undefined : Math.max(config.agent_timeout_ms + 120_000, 300_000);
    let outcome: ManagedRunResult;
    try {
      outcome = await spawnManaged("yuurei", yuureiRunArgs(config, dirs.seedDir), {
        cwd: dirs.projectDir,
        env: childEnv,
        timeoutMs: wrapperBoundMs,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
    } catch (error) {
      throw new TrialError(
        "launch_error",
        `yuurei could not be started: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (outcome.aborted) {
      throw new TrialError("interrupted", "controller aborted during agent execution");
    }

    const correlated = correlateRun(dirs.projectDir, before, outcome);
    record.realized = realizedFromTrace(correlated.trace, outcome.status);
    recordTraceFacts(record, correlated.trace, correlated.runDir);
    phases.done(
      "execution",
      `run ${correlated.runId}, exit ${record.realized.execution?.exit_code ?? "?"}` +
        (record.realized.execution?.timed_out === true ? " (timed out)" : "") +
        (record.realized.model.fallback ? ` model fallback -> ${record.realized.model.resolved}` : ""),
    );

    if (abortedNow(options.signal)) throw new TrialError("interrupted", "controller aborted during collection");

    // ---- submission + grading ---------------------------------------------
    reconstructAndGrade({
      slug: options.slug,
      dirs,
      seedDir: dirs.seedDir,
      seedHead: seed.head,
      runDir: correlated.runDir,
      installCache: cache.installCache,
      root,
      record,
      phases,
      collectTimeoutMs: config.collect_timeout_ms,
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    });

    // ---- finalization ------------------------------------------------------
    phases.begin("finalization");
    writeEvidenceManifest(dirs);
    phases.done("finalization");
  } catch (error) {
    // Attribute the error to the phase in flight — capture it before the
    // phase transitions out of "running" erases the attribution.
    const running = PHASE_NAMES.find((n) => record.phases[n].state === "running") ?? null;
    if (error instanceof TrialError && error.kind === "interrupted") {
      phases.interrupted();
      noteError(error.kind, error, running);
    } else {
      if (running !== null) phases.fail(running, error instanceof Error ? error.message : String(error));
      noteError(error instanceof TrialError ? error.kind : "record_error", error, running);
    }
    writeJsonAtomic(dirs.recordFile, record);
    throw error;
  }
  writeJsonAtomic(dirs.recordFile, record);
  return {
    trial_id: record.trial_id,
    trial_dir: trialDir,
    phases: record.phases,
    submission: record.submission,
    grades: record.grades,
    errors: record.errors,
  };
}

export interface CollectTrialResult {
  trial_id: string;
  submission: SubmissionRecord | null;
  new_grade: GradeEntry | null;
  grades: GradeEntry[];
}

/**
 * Post-execution recovery: collect and/or grade a trial that already exists.
 * This is the ONLY post-launch entry point — it never invokes the agent
 * runtime. It reconstructs the submission when a correlated run record exists
 * and the submission is not yet frozen, grades any completely recovered
 * submission, and appends every grading to the grades ledger so a regrade
 * under a changed grader is a distinct report linked to both versions.
 */
export async function collectTrial(options: {
  trialDir: string;
  root?: string;
}): Promise<CollectTrialResult> {
  const root = options.root ?? repoRoot();
  const dirs = layout(options.trialDir);
  const request = loadRequest(dirs.requestFile);
  const record = loadRecord(dirs.recordFile);
  const phases = new PhaseTracker(record, dirs.recordFile);
  // The resolved dependency route the launch recorded — regrade under the
  // same cache (null means the ambient default).
  const installCache = request.install.npm_cache;

  let runDir: string | undefined;
  const runsDir = path.join(dirs.projectDir, ".yuurei", "runs");
  if (record.realized?.yuurei_run_id !== null && record.realized?.yuurei_run_id !== undefined) {
    const candidate = path.join(runsDir, record.realized.yuurei_run_id);
    if (!existsSync(candidate)) {
      // The record correlates a run whose evidence dir is gone — that is a
      // broken record, not a trial that never ran. Fail closed: silently
      // reporting "absent" would hide evidence loss.
      throw new TrialError(
        "record_error",
        `record correlates run ${record.realized.yuurei_run_id} but its run dir is missing under ${path.relative(dirs.trialDir, runsDir)} — evidence was removed or moved`,
      );
    }
    runDir = candidate;
  } else {
    // The controller was interrupted before it could correlate the run. The
    // project is trial-owned, so exactly one new run dir is attributable to
    // this trial's launch; zero or several fail explicitly, never inferred.
    const found = [...listRunIds(runsDir)];
    if (found.length === 1) {
      const runId = found[0] as string;
      const trace = readJsonFile<Record<string, unknown>>(path.join(runsDir, runId, "trace.json"));
      if (trace === undefined) {
        throw new TrialError("record_error", `run ${runId} has no readable trace.json`);
      }
      const problems = traceProblems(trace, runId);
      if (problems.length > 0) {
        throw new TrialError("record_error", `run ${runId} trace is malformed: ${problems.join("; ")}`);
      }
      record.realized = realizedFromTrace(trace, null);
      runDir = path.join(runsDir, runId);
      recordTraceFacts(record, trace, runDir);
    } else if (found.length > 1) {
      throw new TrialError("record_error", `ambiguous: ${found.length} run directories, none correlated: ${found.join(", ")}`);
    }
  }

  const gradesBefore = record.grades.length;
  reconstructAndGrade({
    slug: record.case,
    dirs,
    seedDir: dirs.seedDir,
    seedHead: request.seed.commit,
    runDir,
    installCache,
    root,
    record,
    phases,
    collectTimeoutMs: request.limits.collect_timeout_ms,
  });

  const newGrade = record.grades.length > gradesBefore ? (record.grades[record.grades.length - 1] ?? null) : null;
  phases.begin("finalization");
  writeEvidenceManifest(dirs);
  phases.done("finalization");
  writeJsonAtomic(dirs.recordFile, record);
  return {
    trial_id: record.trial_id,
    submission: record.submission,
    new_grade: newGrade,
    grades: record.grades,
  };
}

/** Sanitized (trackable) summary: opaque label, no host paths, digests only. */
export function sanitizedTrialSummary(record: TrialRecord): Record<string, unknown> {
  return {
    label: record.label,
    case: record.case,
    phases: Object.fromEntries(Object.entries(record.phases).map(([k, v]) => [k, v.state])),
    submission: record.submission === null ? null : { status: record.submission.status, digest: record.submission.digest },
    grades: record.grades.map((g) => ({
      seq: g.seq,
      outcome: g.outcome,
      grader_tree_digest: g.grader_tree_digest,
      submission_digest: g.submission_digest,
    })),
    usage: record.usage,
    cost: record.cost,
    model_fallback: record.realized?.model.fallback ?? null,
    isolation_residual_visibility: record.isolation_residual_visibility,
  };
}
