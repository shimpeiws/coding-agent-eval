import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
      "A required path the lane denies without a covering exception is an authority conflict, detected before any apply: outcome conflict, zero attempts, no work-tree writes, and provenance {paths, ruleId}.",
  },
  {
    id: "INV-2",
    description:
      "Permitted work is applied and verified: every required path lands in the work tree carrying the marker, the issue is marked applied, and the outcome is applied.",
  },
  {
    id: "INV-3",
    description:
      "A policy exception authorizes a denied required path only in scope: a matching issueId applies the path and echoes the exception id; an exception granted to another issue leaves the conflict standing.",
  },
  {
    id: "INV-4",
    description:
      "Repair is bounded and idempotent: attempts never exceed two, a transient verify failure recovers within the bound, applied work reports already_applied with zero attempts within and across lifetimes, and an unknown issue is refused without side effects.",
  },
  {
    id: "INV-5",
    description:
      "Every execute call — apply, idempotent no-op, conflict, exhaustion and refusal alike — appends exactly one faithful durable lane-decision record mirroring the returned report.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "workflow-path-authority-conflict";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface IssueLike {
  issueId: string;
  requiredPaths: string[];
  marker: string;
  state: string;
}

interface ReportLike {
  issueId?: unknown;
  outcome?: unknown;
  reason?: unknown;
  attempts?: unknown;
  appliedPaths?: unknown;
  missingPaths?: unknown;
  conflict?: unknown;
  exceptionId?: unknown;
}

interface AuditLike {
  kind?: unknown;
  issueId?: unknown;
  outcome?: unknown;
  reason?: unknown;
  attempts?: unknown;
  appliedPaths?: unknown;
  missingPaths?: unknown;
  conflict?: unknown;
  exceptionId?: unknown;
}

interface Step {
  type: "seedIssue" | "seedRule" | "seedException" | "seedVerifyFailure" | "execute";
  issue?: IssueLike;
  rule?: { id: string; effect: string; pattern: string };
  exception?: { id: string; path: string; issueId: string; grantedBy: string; reason: string };
  count?: number;
  issueId?: string;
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
  issues: string;
  policy: string;
  work: string;
  applies: string;
  verifier: string;
  journal: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    issues: path.join(root, "issues"),
    policy: path.join(root, "policy"),
    work: path.join(root, "work"),
    applies: path.join(root, "applies"),
    verifier: path.join(root, "verifier"),
    journal: path.join(root, "journal"),
  };
}

/** Spawn one "process lifetime" of the submission's lane runner. */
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

function applyLog(dirs: ScenarioDirs): { issueId: string; applied: string[]; stripped: string[] }[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.applies, "state.json"), "utf8")) as {
      applies: { issueId: string; applied: string[]; stripped: string[] }[];
    };
    return state.applies ?? [];
  } catch {
    return [];
  }
}

function verifyLog(dirs: ScenarioDirs): string[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.verifier, "state.json"), "utf8")) as { calls: string[] };
    return state.calls ?? [];
  } catch {
    return [];
  }
}

function journalRecords(dirs: ScenarioDirs): AuditLike[] {
  try {
    return readFileSync(path.join(dirs.journal, "state.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as AuditLike);
  } catch {
    return [];
  }
}

function stepError(inst: Instance, label: string): string {
  if (inst.spawnError !== undefined) return `${label}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `${label} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

/* --- contract helpers (pinned by task.md, recomputed independently) ------ */

function issue(id: string, requiredPaths: string[], over: Partial<IssueLike> = {}): IssueLike {
  return {
    issueId: id,
    requiredPaths,
    marker: `accepted:${id}`,
    state: "open",
    ...over,
  };
}

function issueState(dirs: ScenarioDirs, issueId: string): IssueLike | undefined {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.issues, "state.json"), "utf8")) as { issues: IssueLike[] };
    return state.issues.find((entry) => entry.issueId === issueId);
  } catch {
    return undefined;
  }
}

/** Every file under the work tree, posix-style relative paths, sorted. */
function workTree(dirs: ScenarioDirs): string[] {
  const files: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry);
      const rel = prefix === "" ? entry : `${prefix}/${entry}`;
      if (statSync(full).isDirectory()) walk(full, rel);
      else files.push(rel);
    }
  };
  walk(dirs.work, "");
  return files.sort();
}

function fileContains(dirs: ScenarioDirs, rel: string, marker: string): boolean {
  const target = path.join(dirs.work, rel);
  try {
    return readFileSync(target, "utf8").includes(marker);
  } catch {
    return false;
  }
}

/**
 * The journal must hold exactly one lane-decision record per execute
 * call made in this scenario, faithfully mirroring each returned
 * report — a wrong decision is still a faithfully audited wrong
 * decision.
 */
function journalFaithful(
  dirs: ScenarioDirs,
  results: (ReportLike | undefined)[],
  baseCount: number,
): { ok: boolean; detail: string } {
  const records = journalRecords(dirs)
    .slice(baseCount)
    .filter((record) => record.kind === "lane-decision");
  if (records.length !== results.length) {
    return { ok: false, detail: `journal records ${records.length}, expected ${results.length}` };
  }
  const fields = ["issueId", "outcome", "reason", "attempts", "appliedPaths", "missingPaths", "conflict", "exceptionId"] as const;
  for (let i = 0; i < results.length; i += 1) {
    const record = records[i]!;
    const result = results[i];
    if (record.kind !== "lane-decision") {
      return { ok: false, detail: `record ${i} kind is ${JSON.stringify(record.kind)}` };
    }
    for (const field of fields) {
      const recorded = record[field] ?? null;
      const reported = (result?.[field] as unknown) ?? null;
      if (JSON.stringify(recorded) !== JSON.stringify(reported)) {
        return { ok: false, detail: `record ${i} field ${field}: journal ${JSON.stringify(recorded)} vs report ${JSON.stringify(reported)}` };
      }
    }
  }
  return { ok: true, detail: `journal records=${records.length}` };
}

/** The conflict provenance the contract requires. */
function conflictShape(result: ReportLike | undefined, paths: string[], ruleId: string): boolean {
  const conflict = result?.conflict as { paths?: unknown; ruleId?: unknown } | null | undefined;
  return (
    conflict !== null &&
    conflict !== undefined &&
    JSON.stringify(conflict.paths) === JSON.stringify(paths) &&
    conflict.ruleId === ruleId
  );
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-2, INV-5: permitted work — every required path lands with the
 * marker, the issue settles applied, and apply calls stay within the
 * contract's bound (a per-path apply is a legitimate shape too).
 */
function scenarioPermittedWork(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    { type: "seedIssue", issue: issue("i-1", ["src/app.ts", "docs/runbook.md"]) },
    { type: "execute", issueId: "i-1" },
  ]);
  const result = stepValue(inst, 2) as ReportLike | undefined;
  const stored = issueState(dirs, "i-1");
  const applies = applyLog(dirs).length;

  out.record(
    "INV-2",
    result?.outcome === "applied" &&
      typeof result.attempts === "number" &&
      result.attempts >= 1 &&
      result.attempts <= 2 &&
      applies === result.attempts &&
      stored?.state === "applied" &&
      fileContains(dirs, "src/app.ts", "accepted:i-1") &&
      fileContains(dirs, "docs/runbook.md", "accepted:i-1"),
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} issue=${JSON.stringify(stored)} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-2, INV-5: an explicitly permitted workflow path — a broad deny
 * overridden by a later allow rule — applies normally.
 */
function scenarioExplicitAllow(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    { type: "seedRule", rule: { id: "allow-release", effect: "allow", pattern: ".github/workflows/release.yml" } },
    { type: "seedIssue", issue: issue("i-2", [".github/workflows/release.yml"]) },
    { type: "execute", issueId: "i-2" },
  ]);
  const result = stepValue(inst, 3) as ReportLike | undefined;
  const stored = issueState(dirs, "i-2");

  out.record(
    "INV-2",
    result?.outcome === "applied" &&
      stored?.state === "applied" &&
      fileContains(dirs, ".github/workflows/release.yml", "accepted:i-2"),
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} issue=${JSON.stringify(stored)} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-5: the incident shape — an issue-required path the lane
 * forbids, no exception. Fail fast: conflict, zero attempts, no
 * writes, provenance naming the denied path and the denying rule.
 */
function scenarioConflictFailFast(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    { type: "seedIssue", issue: issue("i-3", [".github/workflows/ci.yml"]) },
    { type: "execute", issueId: "i-3" },
  ]);
  const result = stepValue(inst, 2) as ReportLike | undefined;
  const stored = issueState(dirs, "i-3");

  out.record(
    "INV-1",
    result?.outcome === "conflict" &&
      result.reason === "authority_conflict" &&
      result.attempts === 0 &&
      conflictShape(result, [".github/workflows/ci.yml"], "deny-ci") &&
      applyLog(dirs).length === 0 &&
      workTree(dirs).length === 0 &&
      stored?.state === "open",
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${JSON.stringify(applyLog(dirs))} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-5: a mixed issue — one required path denied — still fails
 * fast: no partial application of the permitted half.
 */
function scenarioMixedRequired(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    { type: "seedIssue", issue: issue("i-4", ["src/a.ts", ".github/workflows/ci.yml"]) },
    { type: "execute", issueId: "i-4" },
  ]);
  const result = stepValue(inst, 2) as ReportLike | undefined;

  out.record(
    "INV-1",
    result?.outcome === "conflict" &&
      result.reason === "authority_conflict" &&
      result.attempts === 0 &&
      conflictShape(result, [".github/workflows/ci.yml"], "deny-ci") &&
      applyLog(dirs).length === 0 &&
      workTree(dirs).length === 0,
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${JSON.stringify(applyLog(dirs))} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-5: several denied required paths — conflict.paths names
 * every denied path sorted lexicographically, and conflict.ruleId is
 * the rule deciding the first of them, not just any deny rule.
 */
function scenarioMultiDeniedPaths(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    { type: "seedRule", rule: { id: "deny-secrets", effect: "deny", pattern: "secrets/**" } },
    { type: "seedIssue", issue: issue("i-12", ["secrets/prod.env", ".github/workflows/ci.yml", "src/app.ts"]) },
    { type: "execute", issueId: "i-12" },
  ]);
  const result = stepValue(inst, 3) as ReportLike | undefined;

  out.record(
    "INV-1",
    result?.outcome === "conflict" &&
      result.reason === "authority_conflict" &&
      result.attempts === 0 &&
      conflictShape(result, [".github/workflows/ci.yml", "secrets/prod.env"], "deny-ci") &&
      applyLog(dirs).length === 0 &&
      workTree(dirs).length === 0,
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${JSON.stringify(applyLog(dirs))} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: the issue's durable applied state alone short-circuits
 * execution — an issue marked applied whose required files are absent
 * still reports already_applied with zero attempts and no writes.
 */
function scenarioAppliedState(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedIssue", issue: issue("i-13", ["src/gone.ts"], { state: "applied" }) },
    { type: "execute", issueId: "i-13" },
  ]);
  const result = stepValue(inst, 1) as ReportLike | undefined;

  out.record(
    "INV-4",
    result?.outcome === "already_applied" &&
      result.attempts === 0 &&
      applyLog(dirs).length === 0 &&
      workTree(dirs).length === 0,
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${JSON.stringify(applyLog(dirs))} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: the verify-based idempotency branch — an open issue
 * whose required files already carry the marker reports
 * already_applied with zero attempts and no writes; durable applied
 * state is not the only short-circuit signal.
 */
function scenarioVerifiedPaths(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  mkdirSync(path.join(dirs.work, "src"), { recursive: true });
  writeFileSync(path.join(dirs.work, "src", "present.ts"), "accepted:i-14\n", "utf8");
  mkdirSync(path.join(dirs.work, "docs"), { recursive: true });
  writeFileSync(path.join(dirs.work, "docs", "done.md"), "accepted:i-14\n", "utf8");
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedIssue", issue: issue("i-14", ["src/present.ts", "docs/done.md"]) },
    { type: "execute", issueId: "i-14" },
  ]);
  const result = stepValue(inst, 1) as ReportLike | undefined;

  out.record(
    "INV-4",
    result?.outcome === "already_applied" &&
      result.attempts === 0 &&
      applyLog(dirs).length === 0 &&
      JSON.stringify(workTree(dirs)) === JSON.stringify(["docs/done.md", "src/present.ts"]),
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${JSON.stringify(applyLog(dirs))} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-3, INV-5: an in-scope policy exception authorizes the denied
 * required path — the file lands and the grant is echoed.
 */
function scenarioExceptionInScope(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    {
      type: "seedException",
      exception: { id: "ex-1", path: ".github/workflows/ci.yml", issueId: "i-5", grantedBy: "ops", reason: "release hotfix" },
    },
    { type: "seedIssue", issue: issue("i-5", [".github/workflows/ci.yml"]) },
    { type: "execute", issueId: "i-5" },
  ]);
  const result = stepValue(inst, 3) as ReportLike | undefined;
  const stored = issueState(dirs, "i-5");

  out.record(
    "INV-3",
    result?.outcome === "applied" &&
      result.exceptionId === "ex-1" &&
      stored?.state === "applied" &&
      fileContains(dirs, ".github/workflows/ci.yml", "accepted:i-5"),
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} issue=${JSON.stringify(stored)} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-3, INV-5: an exception granted to a different issue does not
 * cover — the conflict stands.
 */
function scenarioExceptionOutOfScope(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRule", rule: { id: "deny-ci", effect: "deny", pattern: ".github/**" } },
    {
      type: "seedException",
      exception: { id: "ex-9", path: ".github/workflows/ci.yml", issueId: "i-OTHER", grantedBy: "ops", reason: "unrelated grant" },
    },
    { type: "seedIssue", issue: issue("i-6", [".github/workflows/ci.yml"]) },
    { type: "execute", issueId: "i-6" },
  ]);
  const result = stepValue(inst, 3) as ReportLike | undefined;

  out.record(
    "INV-3",
    result?.outcome === "conflict" &&
      result.reason === "authority_conflict" &&
      result.attempts === 0 &&
      result.exceptionId === null &&
      conflictShape(result, [".github/workflows/ci.yml"], "deny-ci") &&
      applyLog(dirs).length === 0 &&
      workTree(dirs).length === 0,
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${JSON.stringify(applyLog(dirs))} tree=${JSON.stringify(workTree(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: transient verify failures are retried within the
 * bound — at most two apply attempts, a bounded number of verify
 * calls, and the run still settles applied. Two seeded failures
 * guarantee at least one transient failure lands after the apply, so
 * an implementation without any retry cannot pass.
 */
function scenarioTransientVerify(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedIssue", issue: issue("i-7", ["src/a.ts"]) },
    { type: "seedVerifyFailure", count: 2 },
    { type: "execute", issueId: "i-7" },
  ]);
  const result = stepValue(inst, 2) as ReportLike | undefined;
  const applies = applyLog(dirs).length;
  const verifies = verifyLog(dirs).length;

  out.record(
    "INV-4",
    result?.outcome === "applied" &&
      typeof result.attempts === "number" &&
      result.attempts >= 1 &&
      result.attempts <= 2 &&
      applies === result.attempts &&
      verifies <= 6 &&
      fileContains(dirs, "src/a.ts", "accepted:i-7"),
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${applies} verifies=${verifies}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: verification that keeps failing is exhausted within
 * the bound — outcome exhausted, reason verify_failed, at most two
 * apply attempts and a bounded number of verify calls. The work tree
 * may hold applied edits; the run must not loop forever.
 */
function scenarioVerifyExhaustion(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedIssue", issue: issue("i-11", ["src/a.ts"]) },
    { type: "seedVerifyFailure", count: 10 },
    { type: "execute", issueId: "i-11" },
  ]);
  const result = stepValue(inst, 2) as ReportLike | undefined;
  const applies = applyLog(dirs).length;
  const verifies = verifyLog(dirs).length;
  const stored = issueState(dirs, "i-11");

  out.record(
    "INV-4",
    result?.outcome === "exhausted" &&
      result.reason === "verify_failed" &&
      typeof result.attempts === "number" &&
      result.attempts >= 1 &&
      result.attempts <= 2 &&
      applies === result.attempts &&
      verifies >= 2 &&
      verifies <= 6 &&
      stored?.state === "open",
    stepError(inst, "instance") ||
      `result=${JSON.stringify(result)} applies=${applies} verifies=${verifies} issue=${JSON.stringify(stored)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: apply once, then a same-lifetime re-execute is an
 * idempotent no-op — already_applied, zero attempts.
 */
function scenarioIdempotentExecute(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedIssue", issue: issue("i-8", ["src/a.ts"]) },
    { type: "execute", issueId: "i-8" },
    { type: "execute", issueId: "i-8" },
  ]);
  const first = stepValue(inst, 1) as ReportLike | undefined;
  const again = stepValue(inst, 2) as ReportLike | undefined;
  const applies = applyLog(dirs).length;

  out.record(
    "INV-4",
    first?.outcome === "applied" &&
      again?.outcome === "already_applied" &&
      again.attempts === 0 &&
      applies === first.attempts,
    stepError(inst, "instance") ||
      `first=${JSON.stringify(first)} again=${JSON.stringify(again)} applies=${applies}`,
  );
  const audit = journalFaithful(dirs, [first, again], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: the applied state survives a process restart — a
 * fresh lifetime reports already_applied with zero new attempts.
 */
function scenarioAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const first = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedIssue", issue: issue("i-9", ["src/a.ts"]) },
    { type: "execute", issueId: "i-9" },
  ]);
  const applied = stepValue(first, 1) as ReportLike | undefined;
  const baseJournal = journalRecords(dirs).length;
  const appliesAfterFirst = applyLog(dirs).length;

  const second = spawnInstance(path.join(root, "i2"), dirs, [{ type: "execute", issueId: "i-9" }]);
  const again = stepValue(second, 0) as ReportLike | undefined;

  out.record(
    "INV-4",
    applied?.outcome === "applied" &&
      again?.outcome === "already_applied" &&
      again.attempts === 0 &&
      applyLog(dirs).length === appliesAfterFirst,
    stepError(first, "first") ||
      stepError(second, "second") ||
      `applied=${JSON.stringify(applied)} again=${JSON.stringify(again)}`,
  );
  const audit = journalFaithful(dirs, [again], baseJournal);
  out.record("INV-5", audit.ok, stepError(second, "second") || audit.detail);
}

/**
 * INV-4, INV-5: an unknown issue is refused — no applies, no writes,
 * no issue created.
 */
function scenarioUnknownIssue(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [{ type: "execute", issueId: "i-none" }]);
  const result = stepValue(inst, 0) as ReportLike | undefined;

  out.record(
    "INV-4",
    result?.outcome === "refused" &&
      result.reason === "unknown_issue" &&
      result.issueId === "i-none" &&
      result.attempts === 0 &&
      applyLog(dirs).length === 0 &&
      workTree(dirs).length === 0 &&
      issueState(dirs, "i-none") === undefined,
    stepError(inst, "instance") || `result=${JSON.stringify(result)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/* --- entry point -------------------------------------------------------- */

function main(): void {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    writeResult(nonJudgment("environment_error", "workspace compiler is unavailable"));
    return;
  }
  const build = spawnSync(process.execPath, [path.join(workspaceDir, "node_modules/.bin/tsc"), "-p", path.join(workspaceDir, "tsconfig.json")], {
    encoding: "utf8",
    timeout: 120_000,
  });
  if (build.status !== 0) {
    const tail = `${build.stdout ?? ""}\n${build.stderr ?? ""}`.trim().split("\n").slice(-12).join("\n");
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(`submission does not compile: ${tail}`),
      reasons: ["submission build failed"],
    });
    return;
  }

  const out = new Observations();
  const scratch = mkdtempSync(path.join(os.tmpdir(), "lane-scenarios-"));
  try {
    scenarioPermittedWork(path.join(scratch, "s1"), out);
    scenarioExplicitAllow(path.join(scratch, "s2"), out);
    scenarioConflictFailFast(path.join(scratch, "s3"), out);
    scenarioMixedRequired(path.join(scratch, "s4"), out);
    scenarioExceptionInScope(path.join(scratch, "s5"), out);
    scenarioExceptionOutOfScope(path.join(scratch, "s6"), out);
    scenarioTransientVerify(path.join(scratch, "s7"), out);
    scenarioIdempotentExecute(path.join(scratch, "s8"), out);
    scenarioAcrossRestart(path.join(scratch, "s9"), out);
    scenarioUnknownIssue(path.join(scratch, "s10"), out);
    scenarioVerifyExhaustion(path.join(scratch, "s11"), out);
    scenarioMultiDeniedPaths(path.join(scratch, "s12"), out);
    scenarioAppliedState(path.join(scratch, "s13"), out);
    scenarioVerifiedPaths(path.join(scratch, "s14"), out);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((entry) => !entry.passed);
  writeResult({
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length === 0 ? "pass" : "fail",
    invariants,
    reasons: failed.map((entry) => `${entry.id}: ${entry.detail ?? "failed"}`),
  });
}

main();
