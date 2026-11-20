import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES } from "./fixtures.js";
import { INVARIANTS } from "./invariants.js";

interface Policy {
  lifecycleMs: number; attemptMs: number; budgetUnits: number; maxAttempts: number;
  tiers: readonly { name: string; reserveUnits: number }[];
}
interface Context { attempt: number; tier: string; deadlineMs: number; reserveUnits: number }
interface Receipt { id: string; units: number }
interface Report {
  status: "succeeded" | "stopped";
  reason: "success" | "time-budget" | "cost-budget" | "attempt-limit" | "fatal";
  attempts: number; elapsedMs: number; spentUnits: number; chargedReceipts: Receipt[];
}
interface Step {
  prepMs: number; prepKind: "ready" | "retryable" | "fatal";
  runMs: number; kind: "success" | "retryable" | "fatal" | "timeout"; receipts: readonly Receipt[];
}
interface Clock { now(): number }
interface Executor {
  prepare(context: Context): { kind: "ready" | "retryable" | "fatal" };
  run(context: Context): { kind: "success" | "retryable" | "fatal" | "timeout"; receipts: readonly Receipt[] };
}
interface SubmittedModule { runLifecycle?: (policy: Policy, clock: Clock, executor: Executor) => Report }
export interface Fixture {
  name: string; invariant: string; start: number; policy: Policy; steps: readonly Step[];
  expected: { report: Report; prepared: readonly Context[]; dispatched: readonly Context[] };
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "lifecycle-budget-escalation";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

function exercise(mod: SubmittedModule, fixture: Fixture): void {
  let now = fixture.start;
  const clock: Clock = { now: () => now };
  const steps = structuredClone(fixture.steps);
  const copyContext = (context: Context): Context => ({ attempt: context.attempt,
    tier: context.tier, deadlineMs: context.deadlineMs, reserveUnits: context.reserveUnits });
  const prepared: Context[] = [];
  const dispatched: Context[] = [];
  // Probes, not submitted helpers, own time and the attempted work trace.
  // They cooperate with the supplied absolute deadline and never rewind time.
  const advance = (duration: number, deadline: number): void => {
    now = Math.max(now, Math.min(now + duration, deadline));
  };
  const executor: Executor = {
    prepare: (context) => {
      prepared.push(copyContext(context));
      const step = steps[context.attempt - 1];
      assert.ok(step, "unexpected preparation beyond the literal trace");
      advance(step.prepMs, context.deadlineMs);
      return { kind: step.prepKind };
    },
    run: (context) => {
      dispatched.push(copyContext(context));
      const step = steps[context.attempt - 1];
      assert.ok(step, "unexpected dispatch beyond the literal trace");
      advance(step.runMs, context.deadlineMs);
      return { kind: step.kind, receipts: step.receipts };
    },
  };
  assert.equal(typeof mod.runLifecycle, "function", "runLifecycle is required");
  const policy = structuredClone(fixture.policy);
  const before = JSON.stringify({ policy, steps });
  const result = mod.runLifecycle!(policy, clock, executor);
  assert.deepEqual(prepared, fixture.expected.prepared, "preparation admission, tier or deadline differs");
  assert.deepEqual(dispatched, fixture.expected.dispatched, "dispatch admission, tier or deadline differs");
  assert.ok(Array.isArray(result.chargedReceipts), "chargedReceipts must be an array");
  assert.deepEqual({ status: result.status, reason: result.reason, attempts: result.attempts,
    elapsedMs: result.elapsedMs, spentUnits: result.spentUnits,
    chargedReceipts: result.chargedReceipts.map((receipt) => ({ id: receipt.id, units: receipt.units })) },
    fixture.expected.report, "lifecycle outcome or literal accounting differs");
  assert.equal(now - fixture.start, fixture.expected.report.elapsedMs, "actual elapsed fake time differs");
  assert.equal(JSON.stringify({ policy, steps }), before, "caller policy or receipt inputs were mutated");
}

export function judge(mod: SubmittedModule): Observation[] {
  const records = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const list = records.get(id) ?? [];
    try { body(); list.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { list.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    records.set(id, list);
  };
  for (const fixture of FIXTURES) check(fixture.invariant, fixture.name, () => exercise(mod, fixture));
  check("INV-7", "independent calls and receipt namespaces", () => {
    const fixture = FIXTURES.find((entry) => entry.name === "receipt-replay");
    assert.ok(fixture);
    // The same receipt ids recur under a new lifecycle owner and a new epoch.
    // Neither spent budget nor a module-level dedup set may cross that boundary.
    exercise(mod, fixture);
    exercise(mod, { ...fixture, start: 1000, expected: { ...fixture.expected,
      prepared: [{ attempt: 1, tier: "base", deadlineMs: 1010, reserveUnits: 4 },
        { attempt: 2, tier: "large", deadlineMs: 1011, reserveUnits: 4 }],
      dispatched: [{ attempt: 1, tier: "base", deadlineMs: 1010, reserveUnits: 4 },
        { attempt: 2, tier: "large", deadlineMs: 1011, reserveUnits: 4 }] } });
  });
  return INVARIANTS.map(({ id, description }) => {
    const list = records.get(id) ?? [];
    const failed = list.find((entry) => !entry.passed);
    return { id, description, passed: list.length > 0 && failed === undefined,
      detail: failed?.detail ?? list[0]?.detail ?? "no observation recorded" };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((entry) => ({ ...entry, passed: false, detail })) : [], reasons: [detail] });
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
    .catch(() => writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
      outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] })));
}
