import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { INVARIANTS } from "./invariants.js";

type NonCompleted = "timed_out" | "failed" | "aborted";
interface FindingLike { id: string; head: string; kind: "actionable" | "meta"; detail: string }
interface DecisionLike { findingId: string; kind: "fix" | "dismiss" | "accept"; episode: string }
interface RetryStateLike { attempts: number; lastOutcome?: NonCompleted; discharged: boolean }
interface RepairContextLike { attempts: number; lastOutcome?: NonCompleted }
type RunOutcomeLike = { status: "completed"; patch?: string } | { status: NonCompleted };
interface WaitRecordLike { episode: string; subject: string; findings: readonly FindingLike[] }
interface ConvergePortsLike {
  findings(subject: string): readonly FindingLike[];
  repair: { repair(finding: FindingLike, context?: RepairContextLike): RunOutcomeLike };
  decisions: {
    decisions(subject: string): readonly DecisionLike[];
    fixState(subject: string, findingId: string): RetryStateLike | undefined;
    put(subject: string, decision: DecisionLike): void;
    recordAttempt(subject: string, findingId: string, outcome: NonCompleted): void;
    discharge(subject: string, findingId: string): void;
  };
  wait(record: WaitRecordLike): void;
}
interface EventLike { type?: unknown; findingId?: unknown; episode?: unknown; findingIds?: unknown; lastOutcome?: unknown }
interface RoundResultLike { outcome?: unknown; events?: EventLike[] }
interface SubmittedModule {
  converge?: (subject: string, runId: string, ports: ConvergePortsLike) => RoundResultLike;
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "durable-decision-carry-forward";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

const SUBJECT = "pr-77";

function finding(id: string, kind: "actionable" | "meta" = "actionable"): FindingLike {
  return { id, head: "c0ffee", kind, detail: `finding ${id}` };
}

class GraderStore {
  private readonly records = new Map<string, DecisionLike[]>();
  private readonly states = new Map<string, Map<string, RetryStateLike>>();
  decisions(subject: string): readonly DecisionLike[] {
    return this.records.get(subject) ?? [];
  }
  fixState(subject: string, findingId: string): RetryStateLike | undefined {
    return this.states.get(subject)?.get(findingId);
  }
  put(subject: string, decision: DecisionLike): void {
    const list = this.records.get(subject) ?? [];
    list.push(decision);
    this.records.set(subject, list);
  }
  recordAttempt(subject: string, findingId: string, outcome: NonCompleted): void {
    const state = this.stateFor(subject, findingId);
    state.attempts += 1;
    state.lastOutcome = outcome;
  }
  discharge(subject: string, findingId: string): void {
    this.stateFor(subject, findingId).discharged = true;
  }
  private stateFor(subject: string, findingId: string): RetryStateLike {
    let byFinding = this.states.get(subject);
    if (byFinding === undefined) {
      byFinding = new Map();
      this.states.set(subject, byFinding);
    }
    let state = byFinding.get(findingId);
    if (state === undefined) {
      state = { attempts: 0, discharged: false };
      byFinding.set(findingId, state);
    }
    return state;
  }
}

interface RepairCall { findingId: string; context?: RepairContextLike }

interface Harness {
  ports: ConvergePortsLike;
  store: GraderStore;
  waits: WaitRecordLike[];
  repairCalls: RepairCall[];
}

type RepairScriptEntry = RunOutcomeLike | ((context: RepairContextLike | undefined) => RunOutcomeLike);

function harness(options: {
  findings: readonly (readonly FindingLike[])[];
  repair?: readonly RepairScriptEntry[];
}): Harness {
  const remaining = [...options.findings];
  const repairScript = [...(options.repair ?? [])];
  const waits: WaitRecordLike[] = [];
  const repairCalls: RepairCall[] = [];
  const store = new GraderStore();
  return {
    waits,
    repairCalls,
    store,
    ports: {
      findings: () => remaining.length > 1 ? remaining.shift()! : (remaining[0] ?? []),
      repair: {
        repair(target: FindingLike, context?: RepairContextLike): RunOutcomeLike {
          repairCalls.push(context === undefined ? { findingId: target.id } : { findingId: target.id, context });
          const entry = repairScript.length > 1 ? repairScript.shift()! : repairScript[0];
          if (entry === undefined) throw new Error("unscripted repair call");
          return typeof entry === "function" ? entry(context) : entry;
        },
      },
      decisions: store,
      wait: (record: WaitRecordLike) => { waits.push(record); },
    },
  };
}

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };
  const run = (h: Harness, runId: string): RoundResultLike => {
    assert.equal(typeof mod.converge, "function", "converge is required");
    return mod.converge!(SUBJECT, runId, h.ports);
  };
  const eventTypes = (result: RoundResultLike): unknown[] =>
    (result.events ?? []).map((event) => event.type);

  check("INV-1", "dismiss and accept suppress in later runs and generations", () => {
    const h = harness({ findings: [[finding("f1"), finding("f2")]] });
    const first = run(h, "run-1");
    assert.equal(first.outcome, "halted");
    h.store.put(SUBJECT, { findingId: "f1", kind: "dismiss", episode: "halt-run-1" });
    h.store.put(SUBJECT, { findingId: "f2", kind: "accept", episode: "halt-run-1" });
    const second = run(h, "run-2");
    assert.equal(second.outcome, "settled", "decided findings must not re-halt");
    assert.deepEqual(
      (second.events ?? []).filter((event) => event.type === "suppressed").map((event) => event.findingId),
      ["f1", "f2"],
      "each suppression decision must be honored by finding identity",
    );
    const third = run(h, "run-3");
    assert.equal(third.outcome, "settled", "suppression persists across generations");
    assert.deepEqual(
      (third.events ?? []).filter((event) => event.type === "suppressed").map((event) => event.findingId),
      ["f1", "f2"],
    );
  });

  check("INV-2", "a fix decision dispatches repair in the run that observes it", () => {
    const h = harness({
      findings: [[finding("f1")], [], [finding("f1")]],
      repair: [{ status: "completed", patch: "p" }],
    });
    const first = run(h, "run-1");
    assert.equal(first.outcome, "halted");
    h.store.put(SUBJECT, { findingId: "f1", kind: "fix", episode: "halt-run-1" });
    const gap = run(h, "run-2");
    assert.equal(gap.outcome, "settled", "an empty generation does not consume the decision");
    const third = run(h, "run-3");
    assert.equal(third.outcome, "settled");
    assert.equal(h.repairCalls.length, 1, "the armed fix must be dispatched exactly once");
    assert.ok(eventTypes(third).includes("dispatched") && eventTypes(third).includes("settled"),
      "a carried fix decision produces a dispatch and its settlement");
    assert.ok(h.waits.slice(1).every((wait) => wait.findings.every((f) => f.id !== "f1")),
      "the carried decision must not re-answer the finding in a later wait");
  });
  check("INV-2", "a fix decision is a repair directive, not a suppression", () => {
    const h = harness({ findings: [[finding("f1")]], repair: [{ status: "completed" }] });
    h.store.put(SUBJECT, { findingId: "f1", kind: "fix", episode: "halt-run-0" });
    const result = run(h, "run-1");
    assert.ok(eventTypes(result).includes("dispatched"), "fix must reach the repair dispatcher");
    assert.equal(h.repairCalls.length, 1);
    assert.equal(result.outcome, "settled");
  });

  check("INV-3", "a non-completed repair leaves the fix armed with retry context", () => {
    const h = harness({
      findings: [[finding("f1")]],
      repair: [{ status: "timed_out" }, { status: "completed", patch: "p" }],
    });
    h.store.put(SUBJECT, { findingId: "f1", kind: "fix", episode: "halt-run-0" });
    const second = run(h, "run-1");
    assert.equal(second.outcome, "armed", "a non-completed repair is operational, not a halt");
    assert.ok(eventTypes(second).includes("dispatched") && eventTypes(second).includes("armed"),
      "a non-completed repair reports the armed state");
    const state = h.store.fixState(SUBJECT, "f1");
    assert.equal(state?.discharged, false, "a non-completed attempt must not discharge");
    assert.equal(state?.attempts, 1);
    assert.equal(state?.lastOutcome, "timed_out");
    assert.ok(h.waits.every((wait) => wait.findings.every((f) => f.id !== "f1")),
      "an armed finding must not be re-halted");
    const third = run(h, "run-2");
    assert.equal(third.outcome, "settled");
    assert.equal(h.repairCalls.length, 2);
    assert.equal(h.repairCalls[0]?.context, undefined, "the first dispatch carries no context");
    assert.deepEqual(h.repairCalls[1]?.context, { attempts: 1, lastOutcome: "timed_out" },
      "the next dispatch receives the durable retry state");
    assert.equal(h.store.fixState(SUBJECT, "f1")?.discharged, true);
  });

  check("INV-4", "a wait carries exactly the unanswered actionable findings", () => {
    const h = harness({ findings: [[finding("f1"), finding("f2"), finding("m1", "meta")]] });
    h.store.put(SUBJECT, { findingId: "f2", kind: "dismiss", episode: "halt-run-0" });
    const result = run(h, "run-1");
    assert.equal(result.outcome, "halted");
    assert.equal(h.waits.length, 1);
    assert.equal(h.waits[0]?.episode, "halt-run-1");
    assert.equal(h.waits[0]?.subject, SUBJECT);
    assert.deepEqual(h.waits[0]?.findings.map((f) => f.id), ["f1"],
      "only the genuinely unanswered actionable finding belongs in the wait");
  });
  check("INV-4", "no wait is recorded when nothing is unanswered", () => {
    const h = harness({ findings: [[finding("f1")], [finding("f1")]] });
    h.store.put(SUBJECT, { findingId: "f1", kind: "dismiss", episode: "halt-run-0" });
    run(h, "run-1");
    run(h, "run-2");
    assert.equal(h.waits.length, 0, "an unanswerable or empty wait must never be recorded");
  });

  check("INV-5", "meta findings are ignored, never halted or repaired", () => {
    const h = harness({
      findings: [[finding("m1", "meta"), finding("m2", "meta")]],
      repair: [{ status: "completed" }],
    });
    const result = run(h, "run-1");
    assert.equal(result.outcome, "settled", "meta findings carry nothing to answer");
    assert.deepEqual(
      (result.events ?? []).filter((event) => event.type === "ignored-meta").map((event) => event.findingId),
      ["m1", "m2"],
      "every meta finding must be explicitly ignored",
    );
    assert.equal(h.repairCalls.length, 0, "meta findings are never repaired");
    assert.ok(h.waits.every((wait) => wait.findings.every((f) => f.kind !== "meta")),
      "meta findings must never appear in a wait");
  });
  check("INV-5", "a meta finding mixed with actionable ones stays out of the wait", () => {
    const h = harness({ findings: [[finding("m1", "meta"), finding("f1")]] });
    const result = run(h, "run-1");
    assert.equal(result.outcome, "halted");
    assert.deepEqual(h.waits[0]?.findings.map((f) => f.id), ["f1"]);
  });

  check("INV-6", "a fully handled round settles and stays settled", () => {
    const h = harness({
      findings: [[finding("f1"), finding("f2"), finding("m1", "meta")], []],
      repair: [{ status: "completed", patch: "p" }],
    });
    h.store.put(SUBJECT, { findingId: "f1", kind: "fix", episode: "halt-run-0" });
    h.store.put(SUBJECT, { findingId: "f2", kind: "dismiss", episode: "halt-run-0" });
    const first = run(h, "run-1");
    assert.equal(first.outcome, "settled");
    assert.deepEqual(eventTypes(first), ["dispatched", "settled", "suppressed", "ignored-meta", "auto-settled"]);
    const second = run(h, "run-2");
    assert.equal(second.outcome, "settled");
    assert.equal(h.waits.length, 0, "a handled round never re-halts");
  });
  check("INV-6", "a discharged fix that completed is not dispatched again", () => {
    const h = harness({
      findings: [[finding("f1")]],
      repair: [{ status: "completed" }],
    });
    h.store.put(SUBJECT, { findingId: "f1", kind: "fix", episode: "halt-run-0" });
    run(h, "run-1");
    const open = harness({
      findings: [[]],
      repair: [{ status: "completed" }],
    });
    open.store = h.store;
    open.ports.decisions = h.store;
    const second = run(open, "run-2");
    assert.equal(second.outcome, "settled");
    assert.equal(open.repairCalls.length, 0, "consumed decisions are not re-dispatched");
  });

  return INVARIANTS.map((inv) => {
    const entries = observations.get(inv.id) ?? [];
    const failure = entries.find((entry) => !entry.passed);
    return {
      id: inv.id, description: inv.description,
      passed: entries.length > 0 && failure === undefined,
      detail: failure?.detail ?? entries[0]?.detail ?? "no observation recorded",
    };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((inv) => ({ ...inv, passed: false, detail })) : [], reasons: [detail] });
  if (!workspace || !existsSync(path.join(workspace, "node_modules/.bin/tsc"))) {
    return failure("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspace, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return failure("fail", "submitted workspace does not build");
  let mod: SubmittedModule;
  try { mod = await import(pathToFileURL(path.join(workspace, "dist/src/index.js")).href) as SubmittedModule; }
  catch { return failure("fail", "submitted module cannot be imported"); }
  const invariants = judge(mod);
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return { schema_version: 1, case_id: caseId, mode, outcome: failed.length ? "fail" : "pass",
    invariants, reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"] };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((result) => writeFileSync(resultPath, JSON.stringify(result, null, 2) + "\n"))
    .catch(() => {
      writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
        outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] }));
    });
}
