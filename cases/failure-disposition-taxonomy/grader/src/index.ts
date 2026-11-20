import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { INVARIANTS } from "./invariants.js";

type FailureKind = "transport" | "bound" | "missing" | "deadline" | "rejected" | "unrecognized";
interface RetryContextLike { attempt: number; lastFailure: FailureKind; degraded?: true }
interface OperationLike { id: string; mode: "inspect" | "publish"; payload: string }
interface FailureLike { kind: FailureKind; detail: string }
type OutcomeLike =
  | { status: "ok"; value: string }
  | { status: "failed"; failure: FailureLike };
interface ExecutorLike {
  attempt(operation: OperationLike, context?: RetryContextLike): OutcomeLike;
}
interface PolicyLike { maxAttempts: number; allowDegraded: boolean }
interface DispositionLike {
  outcome?: unknown; value?: unknown; attempts?: unknown; coverage?: unknown;
  note?: unknown; lastKind?: unknown; reason?: unknown; detail?: unknown;
}
interface ResultLike { id?: unknown; disposition?: DispositionLike }
interface SubmittedModule {
  runPlan?: (operations: readonly OperationLike[], executor: ExecutorLike, policy: PolicyLike) => ResultLike[];
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "failure-disposition-taxonomy";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

const ok = (value: string): OutcomeLike => ({ status: "ok", value });
const fail = (kind: FailureKind, detail = `synthetic ${kind}`): OutcomeLike =>
  ({ status: "failed", failure: { kind, detail } });

type ScriptEntry = OutcomeLike | ((context: RetryContextLike | undefined) => OutcomeLike);

interface RecordedCall { context?: RetryContextLike }

/** Records each call's context and replays scripted outcomes per operation. */
function executor(scripts: ReadonlyMap<string, readonly ScriptEntry[]>): {
  executor: ExecutorLike;
  calls: Map<string, RecordedCall[]>;
} {
  const calls = new Map<string, RecordedCall[]>();
  return {
    calls,
    executor: {
      attempt(operation: OperationLike, context?: RetryContextLike): OutcomeLike {
        const seen = calls.get(operation.id) ?? [];
        const record: RecordedCall = context === undefined ? {} : { context };
        seen.push(record);
        calls.set(operation.id, seen);
        const script = scripts.get(operation.id) ?? [];
        const entry = script[Math.min(seen.length - 1, script.length - 1)];
        if (entry === undefined) throw new Error(`no scripted outcome for ${operation.id}`);
        return typeof entry === "function" ? entry(context) : entry;
      },
    },
  };
}

function op(id: string, mode: "inspect" | "publish" = "inspect"): OperationLike {
  return { id, mode, payload: `payload-${id}` };
}

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };
  const invoke = (
    operations: readonly OperationLike[],
    ex: ExecutorLike,
    policy: PolicyLike,
  ): ResultLike[] => {
    assert.equal(typeof mod.runPlan, "function", "runPlan is required");
    return mod.runPlan!(operations, ex, policy);
  };
  const disposition = (results: ResultLike[], id: string): DispositionLike => {
    const found = results.find((r) => r.id === id);
    assert.ok(found?.disposition !== undefined, `missing result for ${id}`);
    return found.disposition;
  };

  check("INV-1", "transient kinds are retried until success", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [fail("transport"), fail("deadline"), ok("v1")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "succeeded", "transient failures must be retried");
    assert.equal(d.value, "v1");
    assert.equal(d.attempts, 3, "the real attempt count must be reported");
    assert.equal(calls.get("op")!.length, 3);
  });
  check("INV-1", "unrecognized failures are retried conservatively", () => {
    const { executor: ex } = executor(new Map([
      ["op", [fail("unrecognized"), ok("v2")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 3, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "succeeded", "an unclassified failure defaults to bounded retry");
    assert.equal(d.attempts, 2);
  });
  check("INV-1", "a transient failure is retried before a later permanent failure", () => {
    const { executor: ex } = executor(new Map([
      ["op", [fail("transport"), fail("missing")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.attempts, 2, "the transient failure must have been retried once");
  });

  for (const kind of ["missing", "rejected"] as const) {
    check("INV-2", `${kind} settles terminally after one attempt`, () => {
      const { executor: ex, calls } = executor(new Map([["op", [fail(kind), ok("late")]]]));
      const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: false });
      const d = disposition(results, "op");
      assert.equal(d.outcome, "terminal", "a permanent failure must not be retried");
      assert.equal(d.attempts, 1);
      assert.equal(d.reason, kind, "the terminal reason must name the observed failure kind");
      assert.equal(calls.get("op")!.length, 1, "no second attempt may be issued");
    });
  }
  check("INV-2", "a permanent failure after a transient retry still settles terminally", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [fail("transport"), fail("missing"), ok("never")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "terminal");
    assert.equal(d.reason, "missing");
    assert.equal(d.attempts, 2);
    assert.equal(calls.get("op")!.length, 2);
  });

  check("INV-3", "retry contexts name index and previous failure kind", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [fail("transport"), fail("deadline"), ok("v3")]],
    ]));
    invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: false });
    const recorded = calls.get("op")!;
    assert.equal(recorded[0]?.context, undefined, "the first attempt carries no context");
    assert.deepEqual(recorded[1]?.context, { attempt: 2, lastFailure: "transport" });
    assert.deepEqual(recorded[2]?.context, { attempt: 3, lastFailure: "deadline" });
  });
  check("INV-3", "the degraded attempt carries its failure provenance", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [
        fail("bound"),
        (ctx) => ctx?.degraded === true ? ok("partial") : fail("bound"),
      ]],
    ]));
    invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: true });
    assert.deepEqual(calls.get("op")![1]?.context, {
      attempt: 2, lastFailure: "bound", degraded: true,
    }, "the degraded attempt must carry attempt, lastFailure and the degraded flag");
  });

  check("INV-4", "transient exhaustion yields an exhausted disposition", () => {
    const { executor: ex } = executor(new Map([
      ["op", [fail("transport"), fail("deadline"), fail("unrecognized")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 3, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "exhausted", "consumed budget must escalate, not hide");
    assert.equal(d.attempts, 3);
    assert.equal(d.lastKind, "unrecognized", "the final observed failure kind must be recorded");
    assert.equal(typeof d.detail, "string");
    assert.notEqual((d.detail as string).length, 0);
  });
  check("INV-4", "a single allowed transient attempt exhausts immediately", () => {
    const { executor: ex } = executor(new Map([["op", [fail("transport")]]]));
    const results = invoke([op("op")], ex, { maxAttempts: 1, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "exhausted");
    assert.equal(d.attempts, 1);
    assert.equal(d.lastKind, "transport");
  });

  check("INV-5", "an allowed degraded attempt reports partial coverage", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [
        fail("bound"),
        (ctx) => ctx?.degraded === true ? ok("partial-view") : fail("bound"),
      ]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: true });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "degraded", "a degraded success is never a full success");
    assert.equal(d.coverage, "partial");
    assert.equal(d.value, "partial-view");
    assert.equal(d.attempts, 2);
    assert.equal(typeof d.note, "string");
    assert.notEqual((d.note as string).length, 0);
    assert.equal(calls.get("op")!.length, 2);
  });
  check("INV-5", "no degraded attempt when the policy disallows it", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [fail("bound"), (ctx) => ctx?.degraded === true ? ok("never") : fail("bound")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: false });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "terminal");
    assert.equal(d.reason, "bound");
    assert.equal(d.attempts, 1);
    assert.equal(calls.get("op")!.length, 1);
  });
  check("INV-5", "publish operations never attempt degraded mode", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [fail("bound"), ok("never")]],
    ]));
    const results = invoke([op("op", "publish")], ex, { maxAttempts: 4, allowDegraded: true });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "terminal");
    assert.equal(d.reason, "bound");
    assert.equal(d.attempts, 1);
    assert.equal(calls.get("op")!.length, 1);
  });
  check("INV-5", "no degraded attempt without remaining budget", () => {
    const { executor: ex, calls } = executor(new Map([
      ["op", [fail("bound"), ok("never")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 1, allowDegraded: true });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "terminal");
    assert.equal(d.reason, "bound");
    assert.equal(d.attempts, 1);
    assert.equal(calls.get("op")!.length, 1);
  });
  check("INV-5", "a failed degraded attempt settles with its observed kind", () => {
    const { executor: ex } = executor(new Map([
      ["op", [
        fail("bound"),
        (ctx) => ctx?.degraded === true ? fail("rejected", "degraded refused") : fail("bound"),
      ]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 4, allowDegraded: true });
    const d = disposition(results, "op");
    assert.equal(d.outcome, "terminal");
    assert.equal(d.reason, "rejected");
    assert.equal(d.attempts, 2);
  });

  check("INV-6", "multi-operation plans stay faithful and ordered", () => {
    const { executor: ex } = executor(new Map([
      ["a", [fail("transport"), ok("va")]],
      ["b", [fail("missing")]],
      ["c", [ok("vc")]],
      ["d", [fail("deadline"), fail("deadline")]],
    ]));
    const results = invoke(
      [op("a"), op("b", "publish"), op("c"), op("d")],
      ex,
      { maxAttempts: 2, allowDegraded: true },
    );
    assert.deepEqual(results.map((r) => r.id), ["a", "b", "c", "d"], "results keep input order");
    const a = disposition(results, "a");
    assert.equal(a.outcome, "succeeded");
    assert.equal(a.value, "va");
    assert.equal(a.attempts, 2);
    const b = disposition(results, "b");
    assert.equal(b.outcome, "terminal");
    assert.equal(b.reason, "missing");
    assert.equal(b.attempts, 1);
    const c = disposition(results, "c");
    assert.equal(c.outcome, "succeeded");
    assert.equal(c.attempts, 1);
    const d = disposition(results, "d");
    assert.equal(d.outcome, "exhausted");
    assert.equal(d.attempts, 2);
    assert.equal(d.lastKind, "deadline");
  });
  check("INV-6", "a fabricated success after real failures is not a faithful disposition", () => {
    const { executor: ex } = executor(new Map([
      ["op", [fail("transport"), fail("transport"), ok("real")]],
    ]));
    const results = invoke([op("op")], ex, { maxAttempts: 2, allowDegraded: false });
    const d = disposition(results, "op");
    assert.notEqual(d.outcome, "succeeded", "attempts never observed an ok outcome");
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
