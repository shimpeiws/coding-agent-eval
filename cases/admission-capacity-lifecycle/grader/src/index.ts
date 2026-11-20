import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES } from "./fixtures.js";
import { INVARIANTS } from "./invariants.js";

type UnitState = "idle" | "active";
interface CapacityHost {
  state(name: string): UnitState;
  activate(name: string): void;
  deactivate(name: string): void;
}
type StepOutcome = { kind: "ok" } | { kind: "refuse"; reason: string } | { kind: "fault"; detail: string };
interface OperationWork {
  check(opId: string, step: string, unit: string): StepOutcome;
  use(opId: string, step: string, unit: string): { ok: boolean };
}
type OpStep =
  | { type: "check"; name: string }
  | { type: "use"; name: string }
  | { type: "handoff"; owner: string }
  | { type: "nested"; op: OperationSpec };
interface OperationSpec { id: string; unit: string; steps: readonly OpStep[] }
interface OperationReport {
  outcome: "completed" | "refused" | "faulted";
  activated: readonly string[];
  restored: readonly string[];
  transferred: readonly { unit: string; owner: string }[];
  outstanding: readonly string[];
  detail?: string;
}
interface SubmittedModule {
  runOperation?: (spec: OperationSpec, host: CapacityHost, work: OperationWork) => OperationReport;
}

export type TraceEvent =
  | { kind: "activate"; unit: string }
  | { kind: "deactivate"; unit: string }
  | { kind: "check"; op: string; step: string; unit: string; state: UnitState }
  | { kind: "use"; op: string; step: string; unit: string; state: UnitState };
export interface Fixture {
  name: string;
  invariant: string;
  spec: OperationSpec;
  /** Optional second top-level operation run after the first, same host/work. */
  spec2?: OperationSpec;
  initial: Readonly<Record<string, UnitState>>;
  checkOutcomes: Readonly<Record<string, StepOutcome>>;
  useResults: Readonly<Record<string, boolean>>;
  expected: {
    trace: readonly TraceEvent[];
    report: OperationReport;
    report2?: OperationReport;
    final: Readonly<Record<string, UnitState>>;
  };
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "admission-capacity-lifecycle";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

function exercise(mod: SubmittedModule, fixture: Fixture): void {
  const states = new Map<string, UnitState>(Object.entries(fixture.initial));
  const trace: TraceEvent[] = [];
  const host: CapacityHost = {
    state: (name: string) => states.get(name) ?? "idle",
    activate: (name: string) => {
      trace.push({ kind: "activate", unit: name });
      states.set(name, "active");
    },
    deactivate: (name: string) => {
      trace.push({ kind: "deactivate", unit: name });
      states.set(name, "idle");
    },
  };
  const work: OperationWork = {
    check: (opId: string, step: string, unit: string) => {
      trace.push({ kind: "check", op: opId, step, unit, state: host.state(unit) });
      return fixture.checkOutcomes[step] ?? { kind: "ok" };
    },
    use: (opId: string, step: string, unit: string) => {
      trace.push({ kind: "use", op: opId, step, unit, state: host.state(unit) });
      return { ok: fixture.useResults[step] ?? true };
    },
  };
  assert.ok(mod.runOperation !== undefined, "runOperation is required");
  const spec = structuredClone(fixture.spec);
  const spec2 = fixture.spec2 ? structuredClone(fixture.spec2) : undefined;
  const before = JSON.stringify([spec, spec2 ?? null]);
  const report = mod.runOperation(spec, host, work);
  const report2 = spec2 ? mod.runOperation(spec2, host, work) : undefined;
  assert.equal(JSON.stringify([spec, spec2 ?? null]), before, "caller spec was mutated");
  assert.deepEqual(trace, fixture.expected.trace, "host/work call trace or active-state discipline differs");
  const project = (r: OperationReport): OperationReport => ({
    outcome: r.outcome,
    activated: r.activated,
    restored: r.restored,
    transferred: r.transferred,
    outstanding: r.outstanding,
    ...(r.detail !== undefined ? { detail: r.detail } : {}),
  });
  assert.deepEqual(project(report), fixture.expected.report, "operation report differs");
  if (spec2 !== undefined && report2 !== undefined) {
    assert.deepEqual(project(report2), fixture.expected.report2, "second operation report differs");
  }
  assert.deepEqual(Object.fromEntries(states), fixture.expected.final, "final unit states differ");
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
