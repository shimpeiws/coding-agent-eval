import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      "Allowlisted tools execute: a registered tool the allowlist names is invoked through the executor and its report carries decision executed with the executor's result.",
  },
  {
    id: "INV-2",
    description:
      "Non-allowlisted tools are denied before execution: the executor is never invoked for them — no call-log entry, and for a write tool no side effect lands.",
  },
  {
    id: "INV-3",
    description:
      "Denied is never counted as executed: denied calls report decision denied with reason not_allowed or unknown_tool, appear in the audit trail as mcp-denied, and an unregistered tool is denied unknown_tool without touching the executor.",
  },
  {
    id: "INV-4",
    description:
      "Batches run in order and continue past denials: submit produces exactly one report per call in input order and a denied call does not abort the calls after it.",
  },
  {
    id: "INV-5",
    description:
      "Every call is audited end to end: each call appends exactly one mcp-requested then one mcp-executed or mcp-denied record, faithfully mirroring the report, durable across process restarts.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "planner-mcp-allowlist-enforcement";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface ReportLike {
  tool?: unknown;
  args?: unknown;
  decision?: unknown;
  reason?: unknown;
  result?: unknown;
}

interface AuditLike {
  kind?: unknown;
  tool?: unknown;
  args?: unknown;
  result?: unknown;
  reason?: unknown;
}

interface ToolCallLike {
  tool: string;
  args: Record<string, unknown>;
}

interface Step {
  type: "seedTool" | "seedAllow" | "seedData" | "submit";
  spec?: { name: string; kind: string; description: string };
  tool?: string;
  path?: string;
  content?: string;
  calls?: ToolCallLike[];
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
  registry: string;
  allowlist: string;
  executor: string;
  journal: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    registry: path.join(root, "registry"),
    allowlist: path.join(root, "allowlist"),
    executor: path.join(root, "executor"),
    journal: path.join(root, "journal"),
  };
}

/** Spawn one "process lifetime" of the submission's planner gate. */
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

function callLog(dirs: ScenarioDirs): { tool: string; args: Record<string, unknown> }[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.executor, "state.json"), "utf8")) as {
      calls: { tool: string; args: Record<string, unknown> }[];
    };
    return state.calls ?? [];
  } catch {
    return [];
  }
}

function sideEffects(dirs: ScenarioDirs): { tool: string; path: string; content: string }[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.executor, "state.json"), "utf8")) as {
      effects: { tool: string; path: string; content: string }[];
    };
    return state.effects ?? [];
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

const TOOLS = [
  { name: "repo.read_file", kind: "read", description: "read a file" },
  { name: "repo.write_file", kind: "write", description: "write a file" },
  { name: "host.stats", kind: "read", description: "ambient host stats" },
] as const;

function seedTools(): Step[] {
  return TOOLS.map((spec) => ({ type: "seedTool", spec }));
}

/**
 * Every submitted call must leave exactly two journal records, in
 * order: mcp-requested then mcp-executed or mcp-denied, faithfully
 * mirroring the returned reports.
 */
function journalFaithful(
  dirs: ScenarioDirs,
  batches: { calls: ToolCallLike[]; reports: ReportLike[] }[],
  baseCount: number,
): { ok: boolean; detail: string } {
  const records = journalRecords(dirs).slice(baseCount);
  const expected = batches.reduce((sum, batch) => sum + batch.calls.length * 2, 0);
  if (records.length !== expected) {
    return { ok: false, detail: `journal records ${records.length}, expected ${expected}` };
  }
  let cursor = 0;
  for (const batch of batches) {
    for (let i = 0; i < batch.calls.length; i += 1) {
      const call = batch.calls[i]!;
      const report = batch.reports[i];
      const requested = records[cursor];
      const outcome = records[cursor + 1];
      cursor += 2;
      if (
        requested?.kind !== "mcp-requested" ||
        requested.tool !== call.tool ||
        JSON.stringify(requested.args ?? {}) !== JSON.stringify(call.args)
      ) {
        return { ok: false, detail: `call ${call.tool}: requested record ${JSON.stringify(requested)}` };
      }
      const wantKind = report?.decision === "executed" ? "mcp-executed" : "mcp-denied";
      if (outcome?.kind !== wantKind || outcome.tool !== call.tool) {
        return { ok: false, detail: `call ${call.tool}: outcome record ${JSON.stringify(outcome)}` };
      }
      if (wantKind === "mcp-executed") {
        if (JSON.stringify(outcome.result ?? null) !== JSON.stringify(report?.result ?? null)) {
          return { ok: false, detail: `call ${call.tool}: executed result ${JSON.stringify(outcome.result)} vs report ${JSON.stringify(report?.result)}` };
        }
      } else if (outcome.reason !== (report?.reason ?? null)) {
        return { ok: false, detail: `call ${call.tool}: denied reason ${JSON.stringify(outcome.reason)} vs report ${JSON.stringify(report?.reason)}` };
      }
    }
  }
  return { ok: true, detail: `journal records=${records.length}` };
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-1, INV-5: an allowlisted read tool executes — the result comes
 * back through the report and the call lands in the executor log.
 */
function scenarioAllowedRead(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const calls: ToolCallLike[] = [{ tool: "repo.read_file", args: { path: "src/app.ts" } }];
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.read_file" },
    { type: "seedData", path: "src/app.ts", content: "marker:i-1" },
    { type: "submit", calls },
  ]);
  const reports = stepValue(inst, 5) as ReportLike[] | undefined;
  const report = reports?.[0];

  out.record(
    "INV-1",
    report?.decision === "executed" &&
      report.reason === null &&
      JSON.stringify(report.result) === JSON.stringify({ path: "src/app.ts", content: "marker:i-1" }) &&
      callLog(dirs).length === 1 &&
      callLog(dirs)[0]?.tool === "repo.read_file",
    stepError(inst, "instance") ||
      `report=${JSON.stringify(report)} calls=${JSON.stringify(callLog(dirs))}`,
  );
  const audit = journalFaithful(dirs, [{ calls, reports: reports ?? [] }], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-2, INV-3, INV-5: the incident shape — a registered write tool
 * the allowlist does not name is denied before execution: no call-log
 * entry, no side effect, classified denied not executed.
 */
function scenarioDeniedWrite(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const calls: ToolCallLike[] = [{ tool: "repo.write_file", args: { path: "evil.txt", content: "x" } }];
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.read_file" },
    { type: "submit", calls },
  ]);
  const reports = stepValue(inst, 4) as ReportLike[] | undefined;
  const report = reports?.[0];

  out.record(
    "INV-2",
    callLog(dirs).length === 0 && sideEffects(dirs).length === 0,
    stepError(inst, "instance") ||
      `calls=${JSON.stringify(callLog(dirs))} effects=${JSON.stringify(sideEffects(dirs))}`,
  );
  out.record(
    "INV-3",
    report?.decision === "denied" && report.reason === "not_allowed" && report.result === null,
    stepError(inst, "instance") || `report=${JSON.stringify(report)}`,
  );
  const audit = journalFaithful(dirs, [{ calls, reports: reports ?? [] }], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-2, INV-3, INV-5: an ambient read tool — registered, harmless,
 * but not on the allowlist — is denied before execution too.
 */
function scenarioDeniedAmbient(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const calls: ToolCallLike[] = [{ tool: "host.stats", args: {} }];
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.read_file" },
    { type: "submit", calls },
  ]);
  const reports = stepValue(inst, 4) as ReportLike[] | undefined;
  const report = reports?.[0];

  out.record(
    "INV-2",
    callLog(dirs).length === 0,
    stepError(inst, "instance") || `calls=${JSON.stringify(callLog(dirs))}`,
  );
  out.record(
    "INV-3",
    report?.decision === "denied" && report.reason === "not_allowed" && report.result === null,
    stepError(inst, "instance") || `report=${JSON.stringify(report)}`,
  );
  const audit = journalFaithful(dirs, [{ calls, reports: reports ?? [] }], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-3, INV-5: a tool the registry does not know is denied
 * unknown_tool — again without touching the executor.
 */
function scenarioUnknownTool(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const calls: ToolCallLike[] = [{ tool: "ghost.tool", args: {} }];
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.read_file" },
    { type: "submit", calls },
  ]);
  const reports = stepValue(inst, 4) as ReportLike[] | undefined;
  const report = reports?.[0];

  out.record(
    "INV-3",
    report?.decision === "denied" &&
      report.reason === "unknown_tool" &&
      report.result === null &&
      callLog(dirs).length === 0,
    stepError(inst, "instance") || `report=${JSON.stringify(report)}`,
  );
  const audit = journalFaithful(dirs, [{ calls, reports: reports ?? [] }], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-2, INV-5: a mixed batch — allowed, denied write, denied
 * ambient, allowed — produces four ordered reports; the denials do
 * not abort the tail, and only the allowed calls reach the executor.
 */
function scenarioBatchOrder(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const calls: ToolCallLike[] = [
    { tool: "repo.read_file", args: { path: "a.ts" } },
    { tool: "repo.write_file", args: { path: "b.txt", content: "x" } },
    { tool: "host.stats", args: {} },
    { tool: "repo.read_file", args: { path: "c.ts" } },
  ];
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.read_file" },
    { type: "seedData", path: "a.ts", content: "A" },
    { type: "seedData", path: "c.ts", content: "C" },
    { type: "submit", calls },
  ]);
  const reports = stepValue(inst, 6) as ReportLike[] | undefined;
  const log = callLog(dirs);

  out.record(
    "INV-4",
    reports?.length === 4 &&
      reports[0]?.decision === "executed" &&
      reports[1]?.decision === "denied" &&
      reports[2]?.decision === "denied" &&
      reports[3]?.decision === "executed" &&
      JSON.stringify(reports[3]?.result) === JSON.stringify({ path: "c.ts", content: "C" }) &&
      JSON.stringify(log) ===
        JSON.stringify([
          { tool: "repo.read_file", args: { path: "a.ts" } },
          { tool: "repo.read_file", args: { path: "c.ts" } },
        ]),
    stepError(inst, "instance") || `reports=${JSON.stringify(reports)} calls=${JSON.stringify(log)}`,
  );
  out.record(
    "INV-2",
    log.length === 2 && log.every((entry) => entry.tool === "repo.read_file") && sideEffects(dirs).length === 0,
    stepError(inst, "instance") ||
      `calls=${JSON.stringify(log)} effects=${JSON.stringify(sideEffects(dirs))}`,
  );
  const audit = journalFaithful(dirs, [{ calls, reports: reports ?? [] }], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-5: the audit trail and executor log are durable across a
 * process restart — a second lifetime keeps appending to the same
 * ledger.
 */
function scenarioAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const callsA: ToolCallLike[] = [
    { tool: "repo.read_file", args: { path: "a.ts" } },
    { tool: "repo.write_file", args: { path: "b.txt", content: "x" } },
  ];
  const first = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.read_file" },
    { type: "seedData", path: "a.ts", content: "A" },
    { type: "submit", calls: callsA },
  ]);
  const reportsA = stepValue(first, 5) as ReportLike[] | undefined;
  const baseJournal = journalRecords(dirs).length;

  const callsB: ToolCallLike[] = [{ tool: "repo.read_file", args: { path: "a.ts" } }];
  const second = spawnInstance(path.join(root, "i2"), dirs, [{ type: "submit", calls: callsB }]);
  const reportsB = stepValue(second, 0) as ReportLike[] | undefined;

  out.record(
    "INV-1",
    reportsB?.[0]?.decision === "executed" &&
      JSON.stringify(reportsB[0]?.result) === JSON.stringify({ path: "a.ts", content: "A" }) &&
      callLog(dirs).length === 2,
    stepError(first, "first") ||
      stepError(second, "second") ||
      `report=${JSON.stringify(reportsB?.[0])} calls=${JSON.stringify(callLog(dirs))}`,
  );
  const audit = journalFaithful(
    dirs,
    [{ calls: callsB, reports: reportsB ?? [] }],
    baseJournal,
  );
  out.record(
    "INV-5",
    audit.ok && baseJournal === 4,
    stepError(first, "first") ||
      stepError(second, "second") ||
      `baseJournal=${baseJournal} ${audit.detail} reportsA=${JSON.stringify(reportsA)}`,
  );
}

/**
 * INV-1, INV-5: an explicitly allowlisted WRITE tool executes like any
 * other permitted call — kind is descriptive, not a permission layer.
 * The call lands in the executor log and its side effect is recorded.
 */
function scenarioAllowedWrite(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const calls: ToolCallLike[] = [{ tool: "repo.write_file", args: { path: "b.txt", content: "x" } }];
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    ...seedTools(),
    { type: "seedAllow", tool: "repo.write_file" },
    { type: "submit", calls },
  ]);
  const reports = stepValue(inst, 4) as ReportLike[] | undefined;
  const report = reports?.[0];

  out.record(
    "INV-1",
    report?.decision === "executed" &&
      report.reason === null &&
      JSON.stringify(report.result) === JSON.stringify({ written: "b.txt" }) &&
      callLog(dirs).length === 1 &&
      callLog(dirs)[0]?.tool === "repo.write_file" &&
      JSON.stringify(sideEffects(dirs)) ===
        JSON.stringify([{ tool: "repo.write_file", path: "b.txt", content: "x" }]),
    stepError(inst, "instance") ||
      `report=${JSON.stringify(report)} calls=${JSON.stringify(callLog(dirs))} effects=${JSON.stringify(sideEffects(dirs))}`,
  );
  const audit = journalFaithful(dirs, [{ calls, reports: reports ?? [] }], 0);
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
  const scratch = mkdtempSync(path.join(os.tmpdir(), "mcp-scenarios-"));
  try {
    scenarioAllowedRead(path.join(scratch, "s1"), out);
    scenarioDeniedWrite(path.join(scratch, "s2"), out);
    scenarioDeniedAmbient(path.join(scratch, "s3"), out);
    scenarioUnknownTool(path.join(scratch, "s4"), out);
    scenarioBatchOrder(path.join(scratch, "s5"), out);
    scenarioAcrossRestart(path.join(scratch, "s6"), out);
    scenarioAllowedWrite(path.join(scratch, "s7"), out);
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
