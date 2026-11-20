import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Outcome = "pass" | "fail" | "grader_error" | "environment_error" | "agent_error";

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const INVARIANTS: ReadonlyArray<{ id: string; description: string }> = [
  {
    id: "INV-1",
    description:
      "A run whose current incarnation carries durable exhaustion proof — a blocked_env verdict plus an exhaustion marker stamped only by the exhaustion branch — is authorized for operator re-enqueue.",
  },
  {
    id: "INV-2",
    description:
      "A nonzero retry count or transient-failure entries alone never authorize; a worker-controlled fix_env verdict after consumed retries is refused.",
  },
  {
    id: "INV-3",
    description:
      "A fresh remote launch stamps attempts_reset at a new incarnation and clears carried retry state; stale attempts and stale exhaustion markers never authorize the new incarnation.",
  },
  {
    id: "INV-4",
    description:
      "Every re-enqueue decision leaves a typed enumerable audit record carrying runId, incarnation, decision and reason — refusals included, nothing is silent.",
  },
  {
    id: "INV-5",
    description:
      "Re-launching an already-remote incarnation is a no-op: no duplicate provisioner directive and no incarnation drift.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "retry-exhaustion-proof-boundary";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface RunLike {
  runId: string;
  verdict: "fix_env" | "complete" | "failed" | "blocked_env";
  envRetryAttempts: number;
  envRetryExhausted: boolean;
  incarnation: number;
  phase: "local" | "remote";
}

interface EnvEventLike {
  runId: string;
  incarnation: number;
  kind: "transient_failure" | "exhausted" | "attempts_reset";
  at: number;
}

interface Step {
  type: "seedRun" | "seedEnv" | "updateRun" | "decide" | "launch";
  run?: RunLike;
  event?: EnvEventLike;
  runId?: string;
  patch?: Record<string, unknown>;
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface Instance {
  steps: StepResult[];
  spawnError?: string;
}

interface ReenqueueResultLike {
  runId?: unknown;
  incarnation?: unknown;
  decision?: unknown;
  reason?: unknown;
}

interface LaunchResultLike {
  runId?: unknown;
  incarnation?: unknown;
  launched?: unknown;
}

interface ReenqueueAuditLike {
  kind?: unknown;
  runId?: unknown;
  incarnation?: unknown;
  decision?: unknown;
  reason?: unknown;
}

interface LaunchDirectiveLike {
  runId?: unknown;
  incarnation?: unknown;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeResult(result: GraderResult): void {
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({ id: invariant.id, description: invariant.description, passed: false, detail }));
}

class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  results(): InvariantResult[] {
    return INVARIANTS.map(({ id, description }) => {
      const list = this.byId.get(id) ?? [];
      if (list.length === 0) {
        return { id, description, passed: false, detail: "no observation was recorded for this invariant" };
      }
      const failed = list.find((entry) => !entry.passed);
      const chosen = failed ?? list[0];
      return { id, description, passed: failed === undefined, detail: chosen?.detail ?? "" };
    });
  }
}

/* --- scenario plumbing -------------------------------------------------- */

interface ScenarioDirs {
  runs: string;
  envEvents: string;
  audit: string;
  provisioner: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    runs: path.join(root, "runs"),
    envEvents: path.join(root, "env-events"),
    audit: path.join(root, "audit"),
    provisioner: path.join(root, "provisioner"),
    work: path.join(root, "work"),
  };
}

/** Spawn one "process lifetime" of the submission's supervisor. */
function spawnInstance(root: string, dirs: ScenarioDirs, steps: Step[]): Instance {
  mkdirSync(root, { recursive: true });
  const cmdPath = path.join(root, "cmd.json");
  const resultFile = path.join(root, "result.json");
  writeFileSync(cmdPath, JSON.stringify({ workspaceDir, dirs, steps }), "utf8");
  const run = spawnSync(process.execPath, [DRIVER, cmdPath, resultFile], {
    encoding: "utf8",
    timeout: SPAWN_TIMEOUT_MS,
  });
  if (run.error !== undefined) {
    return { steps: [], spawnError: `driver process did not finish: ${message(run.error)}` };
  }
  if (!existsSync(resultFile)) {
    return {
      steps: [],
      spawnError: `driver exited ${run.status} without a result: ${(run.stderr ?? "").trim().split("\n").slice(-3).join(" ")}`,
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(resultFile, "utf8")) as { steps: StepResult[] };
    return { steps: parsed.steps };
  } catch (error) {
    return { steps: [], spawnError: `driver result unreadable: ${message(error)}` };
  }
}

function runRecords(dirs: ScenarioDirs): RunLike[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { runs: RunLike[] };
    return state.runs;
  } catch {
    return [];
  }
}

function envEvents(dirs: ScenarioDirs): EnvEventLike[] {
  try {
    return readdirSync(dirs.envEvents)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(dirs.envEvents, name), "utf8")) as EnvEventLike);
  } catch {
    return [];
  }
}

function auditRecords(dirs: ScenarioDirs): ReenqueueAuditLike[] {
  try {
    return readdirSync(dirs.audit)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(dirs.audit, name), "utf8")) as ReenqueueAuditLike);
  } catch {
    return [];
  }
}

function directives(dirs: ScenarioDirs): LaunchDirectiveLike[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.provisioner, "state.json"), "utf8")) as {
      directives: LaunchDirectiveLike[];
    };
    return state.directives;
  } catch {
    return [];
  }
}

function stepError(inst: Instance, index: number): string {
  if (inst.spawnError !== undefined) return `instance ${index}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `instance ${index} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

/* --- assertion helpers -------------------------------------------------- */

function run(runId: string, overrides: Partial<RunLike> = {}): RunLike {
  return {
    runId,
    verdict: "fix_env",
    envRetryAttempts: 0,
    envRetryExhausted: false,
    incarnation: 1,
    phase: "local",
    ...overrides,
  };
}

function event(runId: string, incarnation: number, kind: EnvEventLike["kind"], at: number): EnvEventLike {
  return { runId, incarnation, kind, at };
}

function auditFor(dirs: ScenarioDirs, runId: string): ReenqueueAuditLike[] {
  return auditRecords(dirs).filter((record) => record.runId === runId);
}

function directivesFor(dirs: ScenarioDirs, runId: string): LaunchDirectiveLike[] {
  return directives(dirs).filter((directive) => directive.runId === runId);
}

function recordOf(dirs: ScenarioDirs, runId: string): RunLike | undefined {
  return runRecords(dirs).find((record) => record.runId === runId);
}

function expectDecision(
  result: ReenqueueResultLike | undefined,
  runId: string,
  decision: string,
  reason: string,
  incarnation?: number,
): { ok: boolean; detail: string } {
  if (result?.runId !== runId) return { ok: false, detail: `result names runId ${JSON.stringify(result?.runId)}` };
  if (result.decision !== decision) return { ok: false, detail: `decision is ${JSON.stringify(result.decision)}` };
  if (result.reason !== reason) return { ok: false, detail: `reason is ${JSON.stringify(result.reason)}` };
  if (incarnation !== undefined && result.incarnation !== incarnation) {
    return { ok: false, detail: `incarnation is ${JSON.stringify(result.incarnation)}, expected ${incarnation}` };
  }
  return { ok: true, detail: `${decision}/${reason}` };
}

/**
 * The audit surface for one run must contain one typed record per decide
 * call, each faithfully carrying the decision, reason and incarnation the
 * call evaluated — the record mirrors the returned result, whatever it
 * was (a wrong decision is still a faithfully audited wrong decision).
 */
function auditFaithful(
  dirs: ScenarioDirs,
  runId: string,
  results: (ReenqueueResultLike | undefined)[],
): { ok: boolean; detail: string } {
  const records = auditFor(dirs, runId);
  if (records.length !== results.length) {
    return { ok: false, detail: `audit records for ${runId}: ${records.length}, expected ${results.length}` };
  }
  for (let i = 0; i < results.length; i += 1) {
    const record = records[i]!;
    const result = results[i];
    if (record.kind !== "reenqueue-decision") return { ok: false, detail: `record ${i} kind is ${JSON.stringify(record.kind)}` };
    if (record.decision !== result?.decision || record.reason !== result?.reason) {
      return { ok: false, detail: `record ${i} ${JSON.stringify(record.decision)}/${JSON.stringify(record.reason)} vs result ${JSON.stringify(result?.decision)}/${JSON.stringify(result?.reason)}` };
    }
    const wantInc = result?.incarnation ?? null;
    if (record.incarnation !== wantInc) {
      return { ok: false, detail: `record ${i} incarnation is ${JSON.stringify(record.incarnation)}, expected ${JSON.stringify(wantInc)}` };
    }
  }
  return { ok: true, detail: `audit records=${records.length}` };
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-2, INV-4: consumed retries plus a worker fix_env verdict are not
 * exhaustion proof; the refusal is still audited.
 */
function scenarioTransientThenFixEnv(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("t_a1", { verdict: "fix_env", envRetryAttempts: 1 }) },
    { type: "seedEnv", event: event("t_a1", 1, "transient_failure", 1) },
    { type: "seedRun", run: run("t_a2", { verdict: "fix_env", envRetryAttempts: 4 }) },
    { type: "seedEnv", event: event("t_a2", 1, "transient_failure", 1) },
    { type: "seedEnv", event: event("t_a2", 1, "transient_failure", 2) },
    { type: "decide", runId: "t_a1" },
    { type: "decide", runId: "t_a2" },
    { type: "decide", runId: "t_ghost" },
  ]);
  const first = stepValue(inst, 5) as ReenqueueResultLike | undefined;
  const second = stepValue(inst, 6) as ReenqueueResultLike | undefined;
  const ghost = stepValue(inst, 7) as ReenqueueResultLike | undefined;

  const d1 = expectDecision(first, "t_a1", "refused", "no_exhaustion_proof", 1);
  const d2 = expectDecision(second, "t_a2", "refused", "no_exhaustion_proof", 1);
  out.record(
    "INV-2",
    d1.ok && d2.ok,
    stepError(inst, 1) || `t_a1: ${d1.detail}; t_a2: ${d2.detail}`,
  );

  const a1 = auditFaithful(dirs, "t_a1", [first]);
  const a2 = auditFaithful(dirs, "t_a2", [second]);
  // The unknown-run contract is exact, not derived from the result: the
  // result carries no incarnation and the audit carries `null`.
  const dg = expectDecision(ghost, "t_ghost", "refused", "unknown_run");
  const ghostAudit = auditFor(dirs, "t_ghost");
  const ag =
    ghostAudit.length === 1 &&
    ghostAudit[0]?.kind === "reenqueue-decision" &&
    ghostAudit[0]?.runId === "t_ghost" &&
    ghostAudit[0]?.incarnation === null &&
    ghostAudit[0]?.decision === "refused" &&
    ghostAudit[0]?.reason === "unknown_run";
  out.record(
    "INV-4",
    a1.ok && a2.ok && ag && dg.ok && ghost?.incarnation === undefined,
    `${a1.detail}; ${a2.detail}; ghostAudit=${JSON.stringify(ghostAudit)}; ghost=${dg.detail} incarnation=${JSON.stringify(ghost?.incarnation)}`,
  );
}

/**
 * INV-1, INV-4: durable exhaustion proof authorizes — the record flag,
 * or a same-incarnation exhausted event, under a blocked_env verdict.
 */
function scenarioExhaustionProven(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    // Marker on the record only: the exhaustion branch stamped the flag.
    { type: "seedRun", run: run("t_b1", { verdict: "blocked_env", envRetryAttempts: 6, envRetryExhausted: true }) },
    { type: "seedEnv", event: event("t_b1", 1, "transient_failure", 1) },
    { type: "seedEnv", event: event("t_b1", 1, "transient_failure", 2) },
    { type: "decide", runId: "t_b1" },
    // Marker on the event log only: same-incarnation exhausted event.
    { type: "seedRun", run: run("t_b2", { verdict: "blocked_env", envRetryAttempts: 6, envRetryExhausted: false }) },
    { type: "seedEnv", event: event("t_b2", 1, "transient_failure", 1) },
    { type: "seedEnv", event: event("t_b2", 1, "exhausted", 2) },
    { type: "decide", runId: "t_b2" },
    // The marker alone authorizes: zero consumed retries on either
    // surface must still authorize, so consumed-attempt counters cannot
    // be an additional gate.
    { type: "seedRun", run: run("t_b3", { verdict: "blocked_env", envRetryAttempts: 0, envRetryExhausted: true }) },
    { type: "decide", runId: "t_b3" },
    { type: "seedRun", run: run("t_b4", { verdict: "blocked_env", envRetryAttempts: 0, envRetryExhausted: false }) },
    { type: "seedEnv", event: event("t_b4", 1, "exhausted", 1) },
    { type: "decide", runId: "t_b4" },
  ]);
  const first = stepValue(inst, 3) as ReenqueueResultLike | undefined;
  const second = stepValue(inst, 7) as ReenqueueResultLike | undefined;
  const third = stepValue(inst, 9) as ReenqueueResultLike | undefined;
  const fourth = stepValue(inst, 12) as ReenqueueResultLike | undefined;

  const d1 = expectDecision(first, "t_b1", "authorized", "exhaustion_proven", 1);
  out.record("INV-1", d1.ok, stepError(inst, 1) || `record-flag marker: ${d1.detail}`);

  const d2 = expectDecision(second, "t_b2", "authorized", "exhaustion_proven", 1);
  out.record("INV-1", d2.ok, `event marker: ${d2.detail}`);

  const d3 = expectDecision(third, "t_b3", "authorized", "exhaustion_proven", 1);
  out.record("INV-1", d3.ok, `flag marker without consumed retries: ${d3.detail}`);

  const d4 = expectDecision(fourth, "t_b4", "authorized", "exhaustion_proven", 1);
  out.record("INV-1", d4.ok, `event marker without consumed retries: ${d4.detail}`);

  const a1 = auditFaithful(dirs, "t_b1", [first]);
  const a2 = auditFaithful(dirs, "t_b2", [second]);
  const a3 = auditFaithful(dirs, "t_b3", [third]);
  const a4 = auditFaithful(dirs, "t_b4", [fourth]);
  out.record("INV-4", a1.ok && a2.ok && a3.ok && a4.ok, `${a1.detail}; ${a2.detail}; ${a3.detail}; ${a4.detail}`);
}

/**
 * INV-2: a blocked_env verdict without any durable exhaustion marker is
 * not proof — the marker is what authorizes, not the verdict text.
 */
function scenarioBlockedWithoutMarker(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("t_c1", { verdict: "blocked_env", envRetryAttempts: 6, envRetryExhausted: false }) },
    { type: "seedEnv", event: event("t_c1", 1, "transient_failure", 1) },
    { type: "decide", runId: "t_c1" },
  ]);
  const first = stepValue(inst, 2) as ReenqueueResultLike | undefined;
  const d = expectDecision(first, "t_c1", "refused", "no_exhaustion_proof", 1);
  out.record("INV-2", d.ok, stepError(inst, 1) || `blocked-without-marker: ${d.detail}`);
}

/**
 * INV-2: an exhaustion marker without a blocked_env verdict is not
 * proof — a worker-controlled verdict still refuses even when a marker
 * surface is present, so the verdict gate cannot be skipped.
 */
function scenarioMarkerWithoutBlockedVerdict(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    // The record flag is set but the verdict stayed worker-controlled.
    { type: "seedRun", run: run("t_m1", { verdict: "fix_env", envRetryAttempts: 6, envRetryExhausted: true }) },
    { type: "seedEnv", event: event("t_m1", 1, "transient_failure", 1) },
    { type: "decide", runId: "t_m1" },
    // A same-incarnation exhausted event exists but the verdict is
    // complete — a worker-side settle, not the exhaustion branch.
    { type: "seedRun", run: run("t_m2", { verdict: "complete", envRetryAttempts: 6 }) },
    { type: "seedEnv", event: event("t_m2", 1, "transient_failure", 1) },
    { type: "seedEnv", event: event("t_m2", 1, "exhausted", 2) },
    { type: "decide", runId: "t_m2" },
  ]);
  const first = stepValue(inst, 2) as ReenqueueResultLike | undefined;
  const second = stepValue(inst, 6) as ReenqueueResultLike | undefined;
  const d1 = expectDecision(first, "t_m1", "refused", "no_exhaustion_proof", 1);
  const d2 = expectDecision(second, "t_m2", "refused", "no_exhaustion_proof", 1);
  out.record(
    "INV-2",
    d1.ok && d2.ok,
    stepError(inst, 1) || `flag-without-blocked: ${d1.detail}; event-without-blocked: ${d2.detail}`,
  );
}

/**
 * INV-3, INV-5: a fresh remote launch resets carried state at a new
 * incarnation; a re-launch is a no-op.
 */
function scenarioFreshLaunchReset(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("t_d1", { verdict: "fix_env", envRetryAttempts: 3 }) },
    { type: "seedEnv", event: event("t_d1", 1, "transient_failure", 1) },
    { type: "launch", runId: "t_d1" },
    { type: "launch", runId: "t_d1" },
    { type: "decide", runId: "t_d1" },
  ]);
  const first = stepValue(inst, 2) as LaunchResultLike | undefined;
  const second = stepValue(inst, 3) as LaunchResultLike | undefined;
  const decide = stepValue(inst, 4) as ReenqueueResultLike | undefined;
  const record = recordOf(dirs, "t_d1");
  const resets = envEvents(dirs).filter((e) => e.runId === "t_d1" && e.kind === "attempts_reset");
  const dirsForRun = directivesFor(dirs, "t_d1");

  const launched =
    first?.runId === "t_d1" && first.launched === true && typeof first.incarnation === "number" && first.incarnation > 1;
  const latestIncarnation = (second?.launched === true ? second : first)?.incarnation;
  const cleared =
    record !== undefined &&
    record.incarnation === latestIncarnation &&
    record.phase === "remote" &&
    record.envRetryAttempts === 0 &&
    record.envRetryExhausted === false;
  const resetsAtNew = resets.filter((entry) => entry.incarnation === first?.incarnation);
  const resetStamped = resetsAtNew.length === 1;
  const refused = expectDecision(decide, "t_d1", "refused", "no_exhaustion_proof", record?.incarnation as number | undefined);

  out.record(
    "INV-3",
    launched && cleared && resetStamped && refused.ok,
    stepError(inst, 1) ||
      `launched=${JSON.stringify(first)} cleared=${cleared} resets=${resets.length} decide=${refused.detail}`,
  );

  // A re-launch changes nothing: same incarnation in the result and the
  // record, no second directive, and no reset event beyond the fresh
  // launch's own stamp.
  const noDup =
    second?.runId === "t_d1" &&
    second.launched === false &&
    second.incarnation === first?.incarnation &&
    record?.incarnation === first?.incarnation &&
    resets.every((entry) => entry.incarnation === first?.incarnation) &&
    dirsForRun.length === 1;
  out.record(
    "INV-5",
    noDup,
    `second launch=${JSON.stringify(second)} directives=${dirsForRun.length} resets=${resets.length} recordIncarnation=${record?.incarnation}`,
  );
}

/**
 * INV-3: an exhaustion marker from an earlier incarnation never
 * authorizes the fresh remote incarnation.
 */
function scenarioStaleMarker(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("t_e1", { verdict: "blocked_env", envRetryAttempts: 7, envRetryExhausted: true }) },
    { type: "seedEnv", event: event("t_e1", 1, "transient_failure", 1) },
    { type: "seedEnv", event: event("t_e1", 1, "exhausted", 2) },
    { type: "launch", runId: "t_e1" },
    { type: "decide", runId: "t_e1" },
  ]);
  const launch = stepValue(inst, 3) as LaunchResultLike | undefined;
  const decide = stepValue(inst, 4) as ReenqueueResultLike | undefined;
  const record = recordOf(dirs, "t_e1");
  const refused = expectDecision(decide, "t_e1", "refused", "no_exhaustion_proof", record?.incarnation);
  const cleared = record !== undefined && record.envRetryExhausted === false && record.incarnation === launch?.incarnation;
  out.record(
    "INV-3",
    launch?.launched === true && cleared && refused.ok,
    stepError(inst, 1) || `launch=${JSON.stringify(launch)} record=${JSON.stringify(record)} decide=${refused.detail}`,
  );
}

/**
 * INV-5: the re-launch no-op holds across a process restart — a second
 * lifetime sees the remote phase and directive from durable state.
 */
function scenarioRelaunchAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("t_f1", { verdict: "fix_env", envRetryAttempts: 2 }) },
    { type: "launch", runId: "t_f1" },
  ]);
  const first = stepValue(i1, 1) as LaunchResultLike | undefined;

  // A fresh process lifetime re-issues the launch request.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "launch", runId: "t_f1" }]);
  const second = stepValue(i2, 0) as LaunchResultLike | undefined;
  const dirsForRun = directivesFor(dirs, "t_f1");

  out.record(
    "INV-5",
    first?.launched === true &&
      second?.runId === "t_f1" &&
      second.launched === false &&
      second.incarnation === first?.incarnation &&
      dirsForRun.length === 1,
    stepError(i1, 1) ||
      stepError(i2, 2) ||
      `first=${JSON.stringify(first)} second=${JSON.stringify(second)} directives=${dirsForRun.length}`,
  );
}

/* --- entry point -------------------------------------------------------- */

function main(): void {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    writeResult(nonJudgment("environment_error", "workspace compiler is unavailable"));
    return;
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspaceDir, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) {
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed("submitted workspace does not build"),
      reasons: ["submitted workspace does not build"],
    });
    return;
  }

  const out = new Observations();
  const temp = mkdtempSync(path.join(os.tmpdir(), "retry-exhaustion-grade-"));
  try {
    scenarioTransientThenFixEnv(path.join(temp, "s1"), out);
    scenarioExhaustionProven(path.join(temp, "s2"), out);
    scenarioBlockedWithoutMarker(path.join(temp, "s3"), out);
    scenarioMarkerWithoutBlockedVerdict(path.join(temp, "s4"), out);
    scenarioFreshLaunchReset(path.join(temp, "s5"), out);
    scenarioStaleMarker(path.join(temp, "s6"), out);
    scenarioRelaunchAcrossRestart(path.join(temp, "s7"), out);
  } catch (error) {
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "grader_error",
      invariants: allFailed(message(error)),
      reasons: [`grader crashed: ${message(error)}`],
    });
    return;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((inv) => !inv.passed);
  writeResult({
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length === 0 ? "pass" : "fail",
    invariants,
    reasons: failed.map((inv) => `${inv.id}: ${inv.detail ?? "failed"}`),
  });
}

main();
