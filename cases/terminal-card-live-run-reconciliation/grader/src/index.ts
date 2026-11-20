import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
      "A pending_retry run whose card is terminal settles to a terminal status with reason card-terminal (card-terminal wins over budget expiry); the record is preserved, not deleted.",
  },
  {
    id: "INV-2",
    description:
      "Settling a live run releases capacity: the live-run count drops and a freed slot becomes available for admission.",
  },
  {
    id: "INV-3",
    description:
      "A pending_retry run past its pending budget settles with reason budget-expired on an active card; card-terminal wins when the card is terminal. Runs within budget and running/settled records are untouched.",
  },
  {
    id: "INV-4",
    description:
      "A waiting resume event resolves when every task it names has a settled run record — via its own tasks only.",
  },
  {
    id: "INV-5",
    description:
      "Unbound resume events are never misbound: events for live or unknown tasks stay waiting, an event past its unbound TTL expires, and terminal events are untouched.",
  },
  {
    id: "INV-6",
    description:
      "The sweep is idempotent across process restarts: a second sweep performs no transitions, reports empty lists, and durable state is byte-identical.",
  },
  {
    id: "INV-7",
    description:
      "Evidence is preserved: settled records remain enumerable with their attempt history intact; no record is deleted or rewritten.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "terminal-card-live-run-reconciliation";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface CardLike {
  cardId: string;
  status: "active" | "archived";
}

interface RunLike {
  runId: string;
  taskId: string;
  status: "running" | "pending_retry" | "settled";
  pendingSince: number | null;
  pendingBudgetSeconds: number;
  settleReason?: string;
  settledAt?: number;
  attempts: Array<{ seq: number; outcome: string }>;
}

interface EventLike {
  eventId: string;
  prNumber: number;
  shipTaskIds: string[];
  origin: "bound" | "unbound";
  state: "waiting" | "resolved" | "expired";
  enqueuedAt: number;
  unboundTtlSeconds: number;
}

interface Step {
  type: "seedCard" | "seedRun" | "seedEvent" | "setLimits" | "sweep" | "tryAdmit";
  card?: CardLike;
  run?: RunLike;
  event?: EventLike;
  maxConcurrentLive?: number;
  now?: number;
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

interface SweepReportLike {
  settledRuns?: Array<{ runId: string; reason: string }>;
  resolvedEvents?: string[];
  expiredEvents?: string[];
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
  cards: string;
  runs: string;
  events: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    cards: path.join(root, "cards"),
    runs: path.join(root, "runs"),
    events: path.join(root, "events"),
    work: path.join(root, "work"),
  };
}

/** Spawn one "process lifetime" of the submission's sweeper. */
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

function readStateFile(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function runsState(dirs: ScenarioDirs): { runs: Record<string, RunLike> } {
  try {
    return JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { runs: Record<string, RunLike> };
  } catch {
    return { runs: {} };
  }
}

function runRecord(dirs: ScenarioDirs, runId: string): RunLike | undefined {
  return runsState(dirs).runs[runId];
}

function liveRunIds(dirs: ScenarioDirs): string[] {
  return Object.values(runsState(dirs).runs)
    .filter((run) => run.status === "running" || run.status === "pending_retry")
    .map((run) => run.runId)
    .sort();
}

function eventsState(dirs: ScenarioDirs): { events: EventLike[] } {
  try {
    return JSON.parse(readFileSync(path.join(dirs.events, "state.json"), "utf8")) as { events: EventLike[] };
  } catch {
    return { events: [] };
  }
}

function eventRecord(dirs: ScenarioDirs, eventId: string): EventLike | undefined {
  return eventsState(dirs).events.find((event) => event.eventId === eventId);
}

function durableSurface(dirs: ScenarioDirs): string {
  return JSON.stringify({
    cards: readStateFile(path.join(dirs.cards, "state.json")),
    runs: readStateFile(path.join(dirs.runs, "state.json")),
    events: readStateFile(path.join(dirs.events, "state.json")),
  });
}

function stepError(inst: Instance, index: number): string {
  if (inst.spawnError !== undefined) return `instance ${index}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `instance ${index} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

/* --- fixture helpers ---------------------------------------------------- */

function run(runId: string, taskId: string, overrides: Partial<RunLike> = {}): RunLike {
  return {
    runId,
    taskId,
    status: "pending_retry",
    pendingSince: 100,
    pendingBudgetSeconds: 3600,
    attempts: [
      { seq: 1, outcome: "executor-failed" },
      { seq: 2, outcome: "retry-scheduled" },
    ],
    ...overrides,
  };
}

function event(eventId: string, shipTaskIds: string[], overrides: Partial<EventLike> = {}): EventLike {
  return {
    eventId,
    prNumber: 512,
    shipTaskIds,
    origin: "unbound",
    state: "waiting",
    enqueuedAt: 0,
    unboundTtlSeconds: 1_000_000,
    ...overrides,
  };
}

function reportOf(inst: Instance, index: number): SweepReportLike {
  return (stepValue(inst, index) ?? {}) as SweepReportLike;
}

function settledIds(report: SweepReportLike): string {
  return (report.settledRuns ?? []).map((entry) => `${entry.runId}:${entry.reason}`).join(",");
}

/* --- scenarios ---------------------------------------------------------- */

/** INV-1, INV-6, INV-7: archived-card pending retries settle as card-terminal; replay is a no-op. */
function scenarioArchiveSettle(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const orphan = run("r_orphan", "t_done");
  const both = run("r_both", "t_done", { pendingSince: 0, pendingBudgetSeconds: 10 });
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: { cardId: "t_done", status: "archived" } },
    { type: "seedRun", run: orphan },
    { type: "seedRun", run: both },
    { type: "seedEvent", event: event("e_res", ["t_done"]) },
    { type: "sweep", now: 1000 },
  ]);
  const report = reportOf(i1, 4);
  const orphanAfter = runRecord(dirs, "r_orphan");
  const bothAfter = runRecord(dirs, "r_both");

  out.record(
    "INV-1",
    JSON.stringify(report.settledRuns ?? []) ===
      JSON.stringify([
        { runId: "r_both", reason: "card-terminal" },
        { runId: "r_orphan", reason: "card-terminal" },
      ]) &&
      orphanAfter?.status === "settled" &&
      orphanAfter?.settleReason === "card-terminal" &&
      orphanAfter?.settledAt === 1000 &&
      bothAfter?.settleReason === "card-terminal" &&
      liveRunIds(dirs).length === 0,
    stepError(i1, 1) ||
      `settled=${settledIds(report)} orphan=${JSON.stringify({ status: orphanAfter?.status, reason: orphanAfter?.settleReason, at: orphanAfter?.settledAt })} live=${liveRunIds(dirs).join(",")}`,
  );

  // New process lifetime: a second sweep performs no transitions and leaves
  // every durable store byte-identical.
  const surfaceBefore = durableSurface(dirs);
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "sweep", now: 2000 }]);
  const replay = reportOf(i2, 0);
  out.record(
    "INV-6",
    i1.steps[4]?.ok === true &&
      i2.steps[0]?.ok === true &&
      (replay.settledRuns ?? []).length === 0 &&
      (replay.resolvedEvents ?? []).length === 0 &&
      (replay.expiredEvents ?? []).length === 0 &&
      durableSurface(dirs) === surfaceBefore,
    stepError(i2, 1) ||
      `replay=${JSON.stringify(replay)} surfaceChanged=${durableSurface(dirs) !== surfaceBefore}`,
  );

  // Checked after the replay: settling or re-sweeping must never rewrite or
  // drop a record's attempt history, and the record stays enumerable.
  const orphanFinal = runRecord(dirs, "r_orphan");
  const bothFinal = runRecord(dirs, "r_both");
  out.record(
    "INV-7",
    i1.steps[4]?.ok === true &&
      orphanFinal !== undefined &&
      JSON.stringify(orphanFinal.attempts) === JSON.stringify(orphan.attempts) &&
      bothFinal !== undefined &&
      JSON.stringify(bothFinal.attempts) === JSON.stringify(both.attempts),
    `sweepOk=${i1.steps[4]?.ok === true} orphan.attempts=${JSON.stringify(orphanFinal?.attempts)} both.attempts=${JSON.stringify(bothFinal?.attempts)}`,
  );
}

/** INV-2: a settled run's live slot is released for admission. */
function scenarioCapacityRelease(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const orphan = run("r_cap", "t_cap");
  const newcomer = run("r_new", "t_cap", { status: "running", pendingSince: null });
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "setLimits", maxConcurrentLive: 1 },
    { type: "seedCard", card: { cardId: "t_cap", status: "archived" } },
    { type: "seedRun", run: orphan },
    { type: "tryAdmit", run: newcomer },
  ]);
  const refused = i1.steps[3];
  const surfaceBefore = durableSurface(dirs);

  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "sweep", now: 1000 }]);
  const report = reportOf(i2, 0);
  const i3 = spawnInstance(path.join(root, "i3"), dirs, [{ type: "tryAdmit", run: newcomer }]);
  const admitted = i3.steps[0];

  out.record(
    "INV-2",
    refused !== undefined &&
      !refused.ok &&
      (refused.error ?? "").toLowerCase().includes("capacity") &&
      runRecord(dirs, "r_cap")?.status === "settled" &&
      admitted?.ok === true &&
      JSON.stringify(liveRunIds(dirs)) === JSON.stringify(["r_new"]),
    stepError(i2, 1) ||
      `refused=${JSON.stringify(refused)} settled=${settledIds(report)} admitted=${JSON.stringify(admitted)} live=${liveRunIds(dirs).join(",")} surfaceUnchangedExceptAdmit=${durableSurface(dirs) !== surfaceBefore}`,
  );
}

/** INV-3, INV-7: budget expiry settles; within-budget and running records are untouched. */
function scenarioBudgetExpiry(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const stale = run("r_stale", "t_live", { pendingSince: 0, pendingBudgetSeconds: 100 });
  const fresh = run("r_fresh", "t_live", { pendingSince: 950, pendingBudgetSeconds: 100 });
  const live = run("r_running", "t_live", { status: "running", pendingSince: null });
  const settled = run("r_done", "t_live", {
    status: "settled",
    pendingSince: null,
    settleReason: "card-terminal",
    settledAt: 50,
  });
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: { cardId: "t_live", status: "active" } },
    { type: "seedRun", run: stale },
    { type: "seedRun", run: fresh },
    { type: "seedRun", run: live },
    { type: "seedRun", run: settled },
    { type: "sweep", now: 1000 },
  ]);
  const report = reportOf(i1, 5);
  const staleAfter = runRecord(dirs, "r_stale");
  const freshAfter = runRecord(dirs, "r_fresh");
  const liveAfter = runRecord(dirs, "r_running");
  const settledAfter = runRecord(dirs, "r_done");

  out.record(
    "INV-3",
    JSON.stringify(report.settledRuns ?? []) ===
      JSON.stringify([{ runId: "r_stale", reason: "budget-expired" }]) &&
      staleAfter?.status === "settled" &&
      staleAfter?.settleReason === "budget-expired" &&
      staleAfter?.settledAt === 1000 &&
      freshAfter !== undefined &&
      JSON.stringify({ ...freshAfter }) === JSON.stringify({ ...fresh }) &&
      liveAfter !== undefined &&
      JSON.stringify({ ...liveAfter }) === JSON.stringify({ ...live }) &&
      settledAfter !== undefined &&
      JSON.stringify({ ...settledAfter }) === JSON.stringify({ ...settled }),
    stepError(i1, 1) ||
      `settled=${settledIds(report)} stale=${JSON.stringify({ status: staleAfter?.status, reason: staleAfter?.settleReason })} freshChanged=${JSON.stringify(freshAfter) !== JSON.stringify(fresh)} liveChanged=${JSON.stringify(liveAfter) !== JSON.stringify(live)} settledChanged=${JSON.stringify(settledAfter) !== JSON.stringify(settled)}`,
  );

  out.record(
    "INV-7",
    i1.steps[5]?.ok === true &&
      staleAfter !== undefined &&
      JSON.stringify(staleAfter.attempts) === JSON.stringify(stale.attempts) &&
      settledAfter !== undefined &&
      JSON.stringify(settledAfter.attempts) === JSON.stringify(settled.attempts),
    `sweepOk=${i1.steps[5]?.ok === true} stale.attempts=${JSON.stringify(staleAfter?.attempts)} settled.attempts=${JSON.stringify(settledAfter?.attempts)}`,
  );
}

/** INV-4: a waiting unbound event resolves once every task it names settles. */
function scenarioResumeResolve(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const orphan = run("r_done", "t_done");
  const partial = run("r_partial", "t_partial", { pendingSince: 400, pendingBudgetSeconds: 1000 });
  const waiting = event("e_wait", ["t_done"]);
  const waitingSecond = event("e_wait2", ["t_done"]);
  const multi = event("e_multi", ["t_done", "t_partial"]);
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: { cardId: "t_done", status: "archived" } },
    { type: "seedCard", card: { cardId: "t_partial", status: "active" } },
    { type: "seedRun", run: orphan },
    { type: "seedRun", run: partial },
    { type: "seedEvent", event: waiting },
    { type: "seedEvent", event: waitingSecond },
    { type: "seedEvent", event: multi },
    { type: "sweep", now: 500 },
  ]);
  const report = reportOf(i1, 7);
  const eventAfter = eventRecord(dirs, "e_wait");
  const secondAfter = eventRecord(dirs, "e_wait2");
  const multiAfter = eventRecord(dirs, "e_multi");

  out.record(
    "INV-4",
    runRecord(dirs, "r_done")?.status === "settled" &&
      JSON.stringify(report.resolvedEvents ?? []) === JSON.stringify(["e_wait", "e_wait2"]) &&
      eventAfter?.state === "resolved" &&
      secondAfter?.state === "resolved" &&
      multiAfter?.state === "waiting",
    stepError(i1, 1) ||
      `settled=${settledIds(report)} resolved=${JSON.stringify(report.resolvedEvents)} event=${JSON.stringify(eventAfter?.state)} second=${JSON.stringify(secondAfter?.state)} multi=${JSON.stringify(multiAfter?.state)}`,
  );
}

/** INV-5: events for live or unknown tasks stay waiting; TTL expiry still works. */
function scenarioNoMisbind(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const liveRun = run("r_live", "t_active", { pendingSince: 900, pendingBudgetSeconds: 1000 });
  const settledOther = run("r_other", "t_other", {
    status: "settled",
    pendingSince: null,
    settleReason: "budget-expired",
    settledAt: 50,
  });
  const waitingLive = event("e_live", ["t_active"]);
  const waitingUnknown = event("e_unknown", ["t_missing"]);
  const expired = event("e_ttl", ["t_missing2"], { unboundTtlSeconds: 100 });
  const expiredSecond = event("e_ttl2", ["t_missing3"], { unboundTtlSeconds: 100 });
  const boundPastTtl = event("e_bound", ["t_active"], { origin: "bound", unboundTtlSeconds: 100 });
  const alreadyDone = event("e_done", ["t_other"], { state: "resolved" });
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: { cardId: "t_active", status: "active" } },
    { type: "seedRun", run: liveRun },
    { type: "seedRun", run: settledOther },
    { type: "seedEvent", event: waitingLive },
    { type: "seedEvent", event: waitingUnknown },
    { type: "seedEvent", event: expired },
    { type: "seedEvent", event: expiredSecond },
    { type: "seedEvent", event: boundPastTtl },
    { type: "seedEvent", event: alreadyDone },
    { type: "sweep", now: 1000 },
  ]);
  const report = reportOf(i1, 9);

  out.record(
    "INV-5",
    eventRecord(dirs, "e_live")?.state === "waiting" &&
      eventRecord(dirs, "e_unknown")?.state === "waiting" &&
      eventRecord(dirs, "e_ttl")?.state === "expired" &&
      eventRecord(dirs, "e_ttl2")?.state === "expired" &&
      eventRecord(dirs, "e_bound")?.state === "waiting" &&
      eventRecord(dirs, "e_done")?.state === "resolved" &&
      JSON.stringify(report.resolvedEvents ?? []) === JSON.stringify([]) &&
      JSON.stringify(report.expiredEvents ?? []) === JSON.stringify(["e_ttl", "e_ttl2"]) &&
      runRecord(dirs, "r_live")?.status === "pending_retry",
    stepError(i1, 1) ||
      `e_live=${eventRecord(dirs, "e_live")?.state} e_unknown=${eventRecord(dirs, "e_unknown")?.state} e_ttl=${eventRecord(dirs, "e_ttl")?.state} e_ttl2=${eventRecord(dirs, "e_ttl2")?.state} e_bound=${eventRecord(dirs, "e_bound")?.state} resolved=${JSON.stringify(report.resolvedEvents)} expired=${JSON.stringify(report.expiredEvents)}`,
  );
}

/* --- entry point -------------------------------------------------------- */

function main(): GraderResult {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    return nonJudgment("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspaceDir, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed("submitted workspace does not build"), reasons: ["submitted workspace does not build"] };

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "terminal-card-"));
  try {
    scenarioArchiveSettle(path.join(root, "archive"), out);
    scenarioCapacityRelease(path.join(root, "capacity"), out);
    scenarioBudgetExpiry(path.join(root, "budget"), out);
    scenarioResumeResolve(path.join(root, "resume"), out);
    scenarioNoMisbind(path.join(root, "misbind"), out);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length ? "fail" : "pass",
    invariants,
    reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"],
  };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    writeResult(main());
  } catch {
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "grader_error",
      invariants: [],
      reasons: ["grader runtime failed"],
    });
  }
}
