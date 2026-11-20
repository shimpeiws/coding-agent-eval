import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { repoRoot } from "../../scripts/lib/paths.js";
import { readJsonFile } from "./yuurei.js";
import {
  armDigest,
  ExperimentError,
  loadExperimentConfig,
  type ExperimentArm,
  type ExperimentConfig,
} from "./experiment.js";
import {
  TRIAL_ID_SHAPE,
  type GradeEntry,
  type PhaseName,
  type RequestedTrial,
  type TrialErrorEntry,
  type TrialRecord,
} from "./trial.js";
import type { TrialConfig } from "./trial-config.js";

/**
 * The integration smoke (issue #27): one real-model trial on
 * `completed-run-adoption` through one frozen pilot cell, plus at most two
 * diagnostic retries. This module owns the smoke's bookkeeping — attempt ids
 * and the derived trial config — and the sanitized record a smoke note is
 * written from. It never launches an agent; `npm run trial` stays the only
 * executor.
 */

/**
 * Attempt budget across the whole issue: attempt 1 is the original smoke,
 * attempts 2–3 are the diagnostic retries the issue caps at two — so three
 * attempts total, never more.
 */
export const SMOKE_MAX_ATTEMPTS = 3;

/**
 * A retained record the report reads is missing or malformed. This is not
 * `ExperimentError` on purpose: the CLI reports it as a record error
 * (exit 3), while config/usage problems stay on exit 2.
 */
export class SmokeRecordError extends Error {}

const SMOKE_ID = /^smoke-(?<rest>.+)-a(?<attempt>[0-9]+)$/;

/** `smoke-<case>-<arm>-a<n>` — single-use like every other trial id. */
export function smokeTrialId(caseSlug: string, armId: string, attempt: number): string {
  return `smoke-${caseSlug}-${armId}-a${attempt}`;
}

/** Smoke trial dirs live with the experiment's retained evidence, gitignored. */
export function smokeTrialsRoot(root: string, retentionDir: string): string {
  return path.join(root, retentionDir, "smoke");
}

export interface SmokeAttempt {
  trial_id: string;
  attempt: number;
}

const SMOKE_SIDECAR = /^(?<id>smoke-.+-a[0-9]+)\.attribution\.json$/;

/**
 * Every recorded smoke attempt under the trials root, oldest first. An
 * attempt counts whether its evidence is a trial directory or only the
 * plan-time attribution sidecar — deleting a failed trial's directory
 * (the documented way to drop one) must not hand its id back for reuse.
 */
export function listSmokeAttempts(trialsRoot: string): SmokeAttempt[] {
  if (!existsSync(trialsRoot)) return [];
  const found = new Map<string, SmokeAttempt>();
  for (const entry of readdirSync(trialsRoot)) {
    const dirMatch = SMOKE_ID.exec(entry);
    const sidecarMatch = SMOKE_SIDECAR.exec(entry);
    const id = dirMatch !== null ? entry : sidecarMatch?.groups?.["id"];
    const attempt = dirMatch !== null ? Number(dirMatch.groups?.["attempt"]) : Number(SMOKE_ID.exec(id ?? "")?.groups?.["attempt"]);
    if (id !== undefined && !Number.isNaN(attempt) && !found.has(id)) {
      found.set(id, { trial_id: id, attempt });
    }
  }
  return [...found.values()].sort((a, b) => a.attempt - b.attempt);
}

/**
 * The next attempt number for this smoke. Every recorded attempt counts —
 * regardless of arm — because the issue's diagnostic cap is across the
 * issue, not per arm. Refusing here is how "at most two additional attempts"
 * stays a bound instead of a convention.
 */
export function nextSmokeAttempt(trialsRoot: string): number {
  const attempts = listSmokeAttempts(trialsRoot);
  if (attempts.length === 0) return 1;
  const next = Math.max(...attempts.map((a) => a.attempt)) + 1;
  if (next > SMOKE_MAX_ATTEMPTS) {
    throw new ExperimentError(
      "usage_error",
      `smoke attempt budget exhausted: ${attempts.length} attempt(s) recorded ` +
        `(${attempts.map((a) => a.trial_id).join(", ")}); the issue allows the ` +
        `original plus two diagnostic retries — investigate the failures instead`,
    );
  }
  return next;
}

/**
 * The trial config a smoke attempt runs under, derived field-for-field from
 * the frozen arm so it cannot drift from the protocol. Written to a file by
 * the caller; `npm run trial` digests its exact bytes into the trial record.
 */
export function deriveSmokeTrialConfig(config: ExperimentConfig, arm: ExperimentArm): TrialConfig {
  return {
    schema_version: 1,
    runtime: arm.runtime,
    profile: `smoke-${arm.id}`,
    model: arm.model,
    isolation: config.isolation,
    agent_timeout_ms: config.agent_timeout_ms,
    collect_timeout_ms: config.collect_timeout_ms,
    forward_env: arm.forward_env,
    credential_bridge: arm.credential_bridge,
    npm_cache: config.npm_cache,
  };
}

export interface SmokeLaunchPlan {
  experiment: string;
  case: string;
  arm: string;
  attempt: number;
  trial_id: string;
  /** Repo-relative path of the derived trial config. */
  config_path: string;
  /** Repo-relative trials root to pass as `npm run trial -- --out`. */
  out_dir: string;
  prior_attempts: SmokeAttempt[];
}

/**
 * What the arm looked like at plan time. Recomputing the arm digest from
 * the experiment config at report time would attribute the run to a
 * config that may have been edited since — the sidecar pins the arm and
 * the experiment digest that actually produced the derived trial config.
 */
export interface SmokeAttribution {
  schema_version: 1;
  arm_id: string;
  arm_digest: string;
  experiment: string;
  experiment_config_digest: string;
  derived_config: string;
  written_at: string;
}

const ATTRIBUTION_SUFFIX = ".attribution.json";

/** One sidecar per attempt — a second plan call must not rewrite a1's pin. */
function attributionPath(trialsRoot: string, trialId: string): string {
  return path.join(trialsRoot, `${trialId}${ATTRIBUTION_SUFFIX}`);
}

/** Resolves the next smoke attempt and writes its derived trial config. */
export function planSmokeLaunch(options: {
  configPath: string;
  armId: string;
  caseSlug: string;
  root?: string;
}): SmokeLaunchPlan {
  const root = options.root ?? repoRoot();
  const { config, digest: experimentConfigDigest } = loadExperimentConfig(options.configPath);
  const arm = config.configurations.find((a) => a.id === options.armId);
  if (arm === undefined) {
    throw new ExperimentError(
      "usage_error",
      `no arm "${options.armId}" in ${options.configPath} (arms: ${config.configurations.map((a) => a.id).join(", ")})`,
    );
  }
  if (!config.cases.includes(options.caseSlug)) {
    throw new ExperimentError(
      "usage_error",
      `case "${options.caseSlug}" is not in the experiment's fixed case set`,
    );
  }
  const trialsRoot = smokeTrialsRoot(root, config.retention.dir);
  const attempt = nextSmokeAttempt(trialsRoot);
  const trialId = smokeTrialId(options.caseSlug, arm.id, attempt);
  // The id composes config-provided strings into a filename — reject
  // anything outside the trial-id shape before it touches the filesystem.
  if (!TRIAL_ID_SHAPE.test(trialId)) {
    throw new ExperimentError(
      "usage_error",
      `smoke trial id "${trialId}" is not a valid trial id (case/arm identifiers must not contain path separators or "..")`,
    );
  }
  const derived = deriveSmokeTrialConfig(config, arm);
  const configPath = path.join(trialsRoot, `${arm.id}.trial.config.json`);
  // Snapshot before the sidecar lands — writing it would make this
  // attempt count itself as a prior attempt.
  const priorAttempts = listSmokeAttempts(trialsRoot);
  mkdirSync(trialsRoot, { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(derived, null, 2)}\n`, "utf8");
  const attribution: SmokeAttribution = {
    schema_version: 1,
    arm_id: arm.id,
    arm_digest: armDigest(arm),
    experiment: config.name,
    experiment_config_digest: experimentConfigDigest,
    derived_config: `${arm.id}.trial.config.json`,
    written_at: new Date().toISOString(),
  };
  writeFileSync(attributionPath(trialsRoot, trialId), `${JSON.stringify(attribution, null, 2)}\n`, "utf8");
  return {
    experiment: config.name,
    case: options.caseSlug,
    arm: arm.id,
    attempt,
    trial_id: trialId,
    config_path: path.relative(root, configPath),
    out_dir: path.relative(root, trialsRoot),
    prior_attempts: priorAttempts,
  };
}

// ------------------------------------------------------------- report ----

/**
 * Which link of execute → recover → grade broke, if any. These are the
 * failure classes the issue wants separated: an environment, capture, or
 * grader failure blocks the pilot; a model verdict — pass or fail — does not.
 */
export type SmokeFailureLink = "environment" | "capture" | "grader";

const PHASE_LINK: Record<PhaseName, SmokeFailureLink> = {
  preparation: "environment",
  execution: "environment",
  submission: "capture",
  grading: "grader",
  finalization: "capture",
};

export interface SmokeClassification {
  /** "model" once a grade exists — the model's verdict is not an infra failure. */
  result_class: "model" | "interrupted" | SmokeFailureLink;
  /** Every link that failed or was interrupted, in pipeline order. */
  failed_links: { phase: PhaseName; class: SmokeFailureLink | "interrupted" }[];
  /** A non-model result or an interrupted trial blocks the measured pilot. */
  blocks_pilot: boolean;
  detail: string;
}

/**
 * Grade outcomes that are actual model verdicts. The taxonomy's other
 * classes are all infrastructure-side: `grader_error` and
 * `environment_error` name the failing link directly, and `agent_error`
 * is defined as the agent run failing, timing out, or producing nothing
 * gradeable — an execution-link failure, never a model judgment
 * (docs/methodology.md). Treating "a grade exists" as integration-intact
 * would hide the failure the smoke exists to catch.
 */
const MODEL_ATTRIBUTED_OUTCOMES = new Set(["pass", "fail"]);

const GRADE_ERROR_CLASS: Record<string, SmokeFailureLink> = {
  grader_error: "grader",
  environment_error: "environment",
  agent_error: "environment",
};

export function classifySmoke(record: TrialRecord): SmokeClassification {
  const failed_links: SmokeClassification["failed_links"] = [];
  for (const name of Object.keys(record.phases) as PhaseName[]) {
    const state = record.phases[name]?.state;
    if (state === "failed") failed_links.push({ phase: name, class: PHASE_LINK[name] });
    else if (state === "interrupted") failed_links.push({ phase: name, class: "interrupted" });
  }
  const interrupted = failed_links.some((l) => l.class === "interrupted");

  let result_class: SmokeClassification["result_class"];
  let detail: string;
  const lastGrade = record.grades[record.grades.length - 1];
  if (interrupted) {
    result_class = "interrupted";
    detail = "controller aborted mid-run; no grade recorded";
  } else if (failed_links.length > 0) {
    const first = failed_links[0] as SmokeClassification["failed_links"][number];
    result_class = first.class as SmokeFailureLink;
    detail = `${first.phase} phase failed — class ${first.class}`;
  } else if (lastGrade !== undefined) {
    // The whole ledger is evidence: an infra error buried under a later
    // passing regrade still happened and still blocks expansion. The
    // newest error grade wins — it is the freshest infrastructure state.
    const lastError = [...record.grades].reverse().find((g) => Object.hasOwn(GRADE_ERROR_CLASS, g.outcome));
    if (lastError !== undefined) {
      result_class = GRADE_ERROR_CLASS[lastError.outcome] as SmokeFailureLink;
      const recovered = !Object.hasOwn(GRADE_ERROR_CLASS, lastGrade.outcome);
      const linkName =
        lastError.outcome === "grader_error"
          ? "grader"
          : lastError.outcome === "agent_error"
            ? "agent run"
            : "grading environment";
      detail = `${lastError.outcome} outcome (seq ${lastError.seq})` +
        (recovered ? `, despite a later ${lastGrade.outcome} verdict` : "") +
        ` — the ${linkName} failed`;
    } else if (!MODEL_ATTRIBUTED_OUTCOMES.has(lastGrade.outcome)) {
      // Fail closed: an outcome the taxonomy does not attribute to the
      // model cannot certify the pipeline — classify as a grader fault.
      result_class = "grader";
      detail = `unrecognized outcome "${lastGrade.outcome}" (seq ${lastGrade.seq}) — cannot attribute to the model`;
    } else {
      result_class = "model";
      detail = `graded (${lastGrade.outcome}) — pipeline integration intact`;
    }
  } else if (record.submission === null || record.submission.status !== "frozen") {
    result_class = "capture";
    detail = `no gradeable submission (${record.submission?.status ?? "none"}${record.submission?.reason !== null && record.submission?.reason !== undefined ? `: ${record.submission.reason}` : ""})`;
  } else {
    result_class = "grader";
    detail = "frozen submission but no grade — grading was skipped or the collect deadline expired";
  }
  return { result_class, failed_links, blocks_pilot: result_class !== "model", detail };
}

export interface SmokeReplay {
  /** How many grade entries exist (1 = the launch grade, ≥2 adds replays). */
  gradings: number;
  outcome_identical: boolean | null;
  invariants_identical: boolean | null;
  submission_digest_identical: boolean | null;
  grader_digest_identical: boolean | null;
  /** null marks an invariant absent from that grading — a dropped invariant is a diff too. */
  invariant_diffs: { id: string; first: boolean | null; last: boolean | null }[];
}

/** First grading vs latest grading — the grade-only replay comparison. */
export function compareGradings(grades: GradeEntry[]): SmokeReplay {
  const first = grades[0];
  const last = grades[grades.length - 1];
  if (grades.length < 2 || first === undefined || last === undefined) {
    return {
      gradings: grades.length,
      outcome_identical: null,
      invariants_identical: null,
      submission_digest_identical: null,
      grader_digest_identical: null,
      invariant_diffs: [],
    };
  }
  // Symmetric over the id union: an invariant dropped or added between
  // gradings must surface as a diff, not read as identical.
  const firstInv = new Map(first.invariants.map((i) => [i.id, i.passed]));
  const lastInv = new Map(last.invariants.map((i) => [i.id, i.passed]));
  const ids = [...new Set([...firstInv.keys(), ...lastInv.keys()])].sort();
  const invariant_diffs = ids
    .filter((id) => firstInv.get(id) !== lastInv.get(id))
    .map((id) => ({ id, first: firstInv.get(id) ?? null, last: lastInv.get(id) ?? null }));
  return {
    gradings: grades.length,
    outcome_identical: first.outcome === last.outcome,
    invariants_identical: invariant_diffs.length === 0,
    submission_digest_identical: first.submission_digest === last.submission_digest,
    grader_digest_identical: first.grader_tree_digest === last.grader_tree_digest,
    invariant_diffs,
  };
}

/**
 * Deep-copies a JSON value with private path roots masked. Phase details,
 * diagnostics, grade reasons, and error strings can carry absolute host
 * paths (e.g. "no run directory was created under /abs/runs") — the
 * report is meant to be committed or pasted into an issue, so anything
 * under the repo, the user's home, or the temp dir is rewritten to a
 * placeholder before it leaves the record.
 */
function sanitizePaths<T>(value: T, masks: readonly [RegExp, string][]): T {
  if (typeof value === "string") {
    let out: string = value;
    for (const [pattern, replacement] of masks) out = out.replace(pattern, replacement);
    return out as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => sanitizePaths(v, masks)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitizePaths(v, masks);
    return out as T;
  }
  return value;
}

function pathMasks(root: string): readonly [RegExp, string][] {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const named: [string, string][] = [
    [root, "<repo>"],
    [os.homedir(), "<home>"],
    [os.tmpdir(), "<tmp>"],
  ];
  try {
    // macOS resolves /var/folders to /private/var/folders — record strings
    // may carry either spelling, so mask the resolved form too.
    const resolved = realpathSync(os.tmpdir());
    if (resolved !== os.tmpdir()) named.push([resolved, "<tmp>"]);
  } catch {
    // An unresolvable tmpdir simply contributes no extra mask.
  }
  // Longest-first so a nested root wins over its prefix.
  const masks: [RegExp, string][] = named
    .sort((a, b) => b[0].length - a[0].length)
    .map(([p, label]) => [new RegExp(escape(p), "g"), label]);
  // Fallback: any remaining absolute path outside the named roots is
  // masked outright — a leading slash not glued to a word char, scheme,
  // placeholder, or tilde. file:// URLs embed absolute paths past the
  // generic rule's scheme guard, and Windows drive-letter paths use no
  // leading slash; both are masked here. Relative paths and URLs survive.
  masks.push([/file:\/\/[^\s"'()[\]]+/g, "<file-url>"]);
  // Drive-letter paths either separator (C:\x, C:/x) and UNC shares.
  // The letter must not be glued to a scheme tail — https://x is a URL,
  // not an s:/ drive path.
  masks.push([/(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'()[\]]+/g, "<path>"]);
  masks.push([/\\\\[^\s"'()[\]]+/g, "<path>"]);
  masks.push([/(?<![\w:/~>])\/(?:[\w.~+@-]+\/)*[\w.~+@-]+/g, "<path>"]);
  return masks;
}

export interface SmokeReport {
  schema_version: 1;
  trial_id: string;
  label: string;
  case: string;
  arm: string;
  attempt: number;
  attribution: {
    eval_head: string;
    eval_dirty: boolean;
    experiment: string;
    /** The arm digest recorded at plan time (or recomputed — see source flag). */
    arm_digest: string;
    arm_digest_source: "recorded" | "recomputed";
    /** True when the current config's arm no longer matches the recorded digest. */
    arm_config_drifted: boolean;
    experiment_config_digest: string | null;
    /** True when the experiment config itself changed since plan time. */
    experiment_config_drifted: boolean;
    /** sha256 of the exact derived trial-config bytes the run executed under. */
    config_digest: string;
    case_tree_digest: string;
    grader_tree_digest: string;
    task_sha256: string;
    seed: RequestedTrial["seed"];
  };
  versions: RequestedTrial["versions"];
  runtime: RequestedTrial["runtime"];
  limits: RequestedTrial["limits"];
  phases: TrialRecord["phases"];
  realized: TrialRecord["realized"];
  submission: TrialRecord["submission"];
  usage: TrialRecord["usage"];
  cost: TrialRecord["cost"];
  transcript: TrialRecord["transcript"];
  diagnostics: string[];
  grades: GradeEntry[];
  replay: SmokeReplay;
  errors: TrialErrorEntry[];
  classification: SmokeClassification;
  isolation_residual_visibility: string;
}

/**
 * Parses `smoke-<case>-<arm>-a<n>` against the configured arms. Case slugs
 * and arm ids both contain hyphens, so the arm is resolved by membership in
 * the config — never by position.
 */
export function parseSmokeTrialId(
  trialId: string,
  config: ExperimentConfig,
): { caseSlug: string; armId: string; attempt: number } | null {
  const match = SMOKE_ID.exec(trialId);
  if (match === null || match.groups === undefined) return null;
  const rest = match.groups["rest"] as string;
  const attempt = Number(match.groups["attempt"]);
  for (const arm of config.configurations) {
    for (const caseSlug of config.cases) {
      if (rest === `${caseSlug}-${arm.id}`) return { caseSlug, armId: arm.id, attempt };
    }
  }
  return null;
}

/**
 * The sanitized smoke record: digests and identities only — no absolute
 * host paths and no credential material — so it can be quoted into a
 * committed smoke note or pasted in an issue.
 */
export function buildSmokeReport(options: {
  trialDir: string;
  configPath: string;
  root?: string;
}): SmokeReport {
  const root = options.root ?? repoRoot();
  const { config, digest: currentConfigDigest } = loadExperimentConfig(options.configPath);
  const rawRequest = readJsonFile<RequestedTrial>(path.join(options.trialDir, "request.json"));
  const rawRecord = readJsonFile<TrialRecord>(path.join(options.trialDir, "trial.json"));
  const malformed = (file: string) =>
    new SmokeRecordError(`${options.trialDir}/${file} is missing or malformed`);
  if (
    rawRequest === null ||
    typeof rawRequest !== "object" ||
    rawRequest.schema_version !== 1 ||
    rawRequest.case === null ||
    rawRequest.case === undefined ||
    typeof rawRequest.case !== "object"
  ) {
    throw malformed("request.json");
  }
  if (
    rawRecord === null ||
    typeof rawRecord !== "object" ||
    rawRecord.schema_version !== 1 ||
    rawRecord.trial_id !== rawRequest.trial_id ||
    rawRecord.phases === null ||
    rawRecord.phases === undefined ||
    typeof rawRecord.phases !== "object" ||
    !Array.isArray(rawRecord.grades) ||
    // Each entry must carry the fields the report dereferences — a
    // truncated ledger reports malformed, not a TypeError.
    !rawRecord.grades.every(
      (g) =>
        g !== null &&
        typeof g === "object" &&
        typeof g.outcome === "string" &&
        Array.isArray(g.invariants) &&
        g.invariants.every((i) => i !== null && typeof i === "object" && typeof i.id === "string" && typeof i.passed === "boolean"),
    ) ||
    // `submission` is required on the record even when null — a file that
    // never wrote the field is malformed, not "no submission".
    !("submission" in rawRecord)
  ) {
    throw malformed("trial.json");
  }
  const parsed = parseSmokeTrialId(rawRequest.trial_id, config);
  if (parsed === null || parsed.caseSlug !== rawRecord.case) {
    throw new ExperimentError(
      "usage_error",
      `trial id "${rawRequest.trial_id}" is not a smoke id for this experiment's cases/arms`,
    );
  }
  // Everything quoted from the live record is sanitized before it leaves
  // — request fields like config_path, phase details, diagnostics, grade
  // reasons, and errors can carry absolute host paths.
  const request = sanitizePaths(rawRequest, pathMasks(root));
  const record = sanitizePaths(rawRecord, pathMasks(root));
  const arm = config.configurations.find((a) => a.id === parsed.armId) as ExperimentArm;
  // Prefer the attribution pinned at plan time; a recomputed digest only
  // stands in when the sidecar is absent (e.g. a hand-staged trial).
  const sidecar = readJsonFile<SmokeAttribution>(
    attributionPath(path.dirname(options.trialDir), request.trial_id),
  );
  // A null or scalar sidecar is "absent" — only an object pins attribution.
  const sidecarValid =
    sidecar !== null && typeof sidecar === "object" && sidecar.arm_id === parsed.armId;
  const currentArmDigest = armDigest(arm);
  const armDigestRecorded = sidecarValid ? sidecar.arm_digest : currentArmDigest;
  return {
    schema_version: 1,
    trial_id: request.trial_id,
    label: record.label,
    case: record.case,
    arm: parsed.armId,
    attempt: parsed.attempt,
    attribution: {
      eval_head: request.case.eval_head,
      eval_dirty: request.case.eval_dirty,
      experiment: config.name,
      arm_digest: armDigestRecorded,
      arm_digest_source: sidecarValid ? "recorded" : "recomputed",
      arm_config_drifted: sidecarValid && armDigestRecorded !== currentArmDigest,
      experiment_config_digest: sidecarValid ? sidecar.experiment_config_digest : null,
      experiment_config_drifted: sidecarValid && sidecar.experiment_config_digest !== currentConfigDigest,
      config_digest: request.config_digest,
      case_tree_digest: request.case.case_tree_digest,
      grader_tree_digest: request.case.grader_tree_digest,
      task_sha256: request.case.task_sha256,
      seed: request.seed,
    },
    versions: request.versions,
    runtime: request.runtime,
    limits: request.limits,
    phases: record.phases,
    realized: record.realized,
    submission: record.submission,
    usage: record.usage,
    cost: record.cost,
    transcript: record.transcript,
    diagnostics: record.diagnostics,
    grades: record.grades,
    replay: compareGradings(record.grades),
    errors: record.errors,
    classification: classifySmoke(record),
    isolation_residual_visibility: record.isolation_residual_visibility,
  };
}
