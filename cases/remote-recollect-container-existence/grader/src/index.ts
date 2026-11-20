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
      "A quarantined run is promoted only when the probe proves its container exists; missing, inconclusive or vanished-mid-flight containers never reach recollecting state.",
  },
  {
    id: "INV-2",
    description:
      "A refused recollect is safe: the run stays quarantined, no discard/destroy is issued, no collect budget is consumed, and discard remains an operator decision.",
  },
  {
    id: "INV-3",
    description:
      "Probe uncertainty is bounded: inconclusive answers are retried at most the probe budget, then refused probe_inconclusive — no unbounded probing or retry spin.",
  },
  {
    id: "INV-4",
    description:
      "A successful recollect promotes once: state becomes recollecting, collect budget resets to full, and re-recollect is an idempotent no-op within and across lifetimes.",
  },
  {
    id: "INV-5",
    description:
      "Every recollect call — success, refusal and unknown run alike — appends exactly one faithful durable audit record.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "remote-recollect-container-existence";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;
const PROBE_BUDGET = 4;
const COLLECT_BUDGET = 10;

interface RunLike {
  runId: string;
  state: string;
  containerId: string;
  collectBudget: number;
  promotedAt: string | null;
}

interface ResultLike {
  runId?: unknown;
  outcome?: unknown;
  reason?: unknown;
  probeCount?: unknown;
  guidance?: unknown;
}

interface AuditLike {
  kind?: unknown;
  runId?: unknown;
  outcome?: unknown;
  reason?: unknown;
  probeCount?: unknown;
  guidance?: unknown;
}

interface Step {
  type: "seedRun" | "seedContainer" | "recollect";
  run?: RunLike;
  containerId?: string;
  container?: { answer: string; vanishAfter?: number };
  runId?: string;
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
  runs: string;
  probe: string;
  journal: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    runs: path.join(root, "runs"),
    probe: path.join(root, "probe"),
    journal: path.join(root, "journal"),
    work: path.join(root, "work"),
  };
}

/** Spawn one "process lifetime" of the submission's recollector. */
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

function runs(dirs: ScenarioDirs): RunLike[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { runs: RunLike[] };
    return state.runs;
  } catch {
    return [];
  }
}

function discardLog(dirs: ScenarioDirs): string[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { discards: string[] };
    return state.discards ?? [];
  } catch {
    return [];
  }
}

function probeLog(dirs: ScenarioDirs): { containerId: string; answer: string }[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.probe, "state.json"), "utf8")) as {
      log: { containerId: string; answer: string }[];
    };
    return state.log ?? [];
  } catch {
    return [];
  }
}

/**
 * Once a `missing` answer arrives the container is known-gone; the
 * public bound (task.md clause 2) allows at most one confirmation
 * probe before the refusal is issued.
 */
function probesWithinMissingBound(probes: { answer: string }[]): boolean {
  const firstMissing = probes.findIndex((probe) => probe.answer === "missing");
  return firstMissing >= 0 && probes.length <= firstMissing + 2;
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

function run(id: string, over: Partial<RunLike> = {}): RunLike {
  return {
    runId: id,
    state: "quarantined",
    containerId: `ctr-${id}`,
    collectBudget: 3,
    promotedAt: null,
    ...over,
  };
}

function runState(dirs: ScenarioDirs, runId: string): RunLike | undefined {
  return runs(dirs).find((entry) => entry.runId === runId);
}

/**
 * The journal must hold exactly one recollect-decision record per
 * recollect call made in this scenario, faithfully mirroring each
 * returned result — a wrong decision is still a faithfully audited
 * wrong decision.
 */
function journalFaithful(
  dirs: ScenarioDirs,
  results: (ResultLike | undefined)[],
  baseCount: number,
): { ok: boolean; detail: string } {
  const records = journalRecords(dirs)
    .slice(baseCount)
    .filter((record) => record.kind === "recollect-decision");
  if (records.length !== results.length) {
    return { ok: false, detail: `journal records ${records.length}, expected ${results.length}` };
  }
  for (let i = 0; i < results.length; i += 1) {
    const record = records[i]!;
    const result = results[i];
    if (record.kind !== "recollect-decision") {
      return { ok: false, detail: `record ${i} kind is ${JSON.stringify(record.kind)}` };
    }
    if (
      record.runId !== result?.runId ||
      record.outcome !== result?.outcome ||
      (record.reason ?? null) !== (result?.reason ?? null) ||
      record.probeCount !== result?.probeCount ||
      (record.guidance ?? null) !== (result?.guidance ?? null)
    ) {
      return { ok: false, detail: `record ${i} does not mirror result ${JSON.stringify(result)}` };
    }
  }
  return { ok: true, detail: `journal records=${records.length}` };
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-1, INV-4, INV-5: a quarantined run on a present container is
 * promoted once — two probes, budget reset, stamp — and re-recollect
 * is an idempotent no-op.
 */
function scenarioHappyPath(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("r-1") },
    { type: "seedContainer", containerId: "ctr-r-1", container: { answer: "present" } },
    { type: "recollect", runId: "r-1" },
    { type: "recollect", runId: "r-1" },
  ]);
  const first = stepValue(inst, 2) as ResultLike | undefined;
  const again = stepValue(inst, 3) as ResultLike | undefined;
  const stored = runState(dirs, "r-1");
  const probes = probeLog(dirs);

  // A contract-legal promotion needs at least the qualifying and
  // confirmation probes, stays within the probe budget, and reports a
  // truthful probeCount.
  const promoted =
    first?.outcome === "recollected" &&
    first?.reason === null &&
    first?.probeCount === probes.length &&
    probes.length >= 2 &&
    probes.length <= PROBE_BUDGET &&
    stored?.state === "recollecting" &&
    stored.collectBudget === COLLECT_BUDGET &&
    stored.promotedAt !== null;
  const idempotent =
    again?.outcome === "already_recovered" &&
    probes.length === first?.probeCount &&
    stored?.state === "recollecting";

  // INV-1 grades only that the run reached recollecting state through a
  // recollected outcome — budget/stamp fidelity is INV-4's surface.
  out.record(
    "INV-1",
    first?.outcome === "recollected" && stored?.state === "recollecting",
    stepError(inst, "instance") || `first=${JSON.stringify(first)} state=${JSON.stringify(stored)}`,
  );
  out.record(
    "INV-4",
    promoted && idempotent,
    stepError(inst, "instance") || `again=${JSON.stringify(again)} probes=${probes.length} state=${JSON.stringify(stored)}`,
  );
  const audit = journalFaithful(dirs, [first, again], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-2, INV-5: a missing container refuses safely — the run
 * stays quarantined, nothing is discarded and guidance is offered.
 */
function scenarioMissingContainer(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("r-1") },
    { type: "seedContainer", containerId: "ctr-r-1", container: { answer: "missing" } },
    { type: "recollect", runId: "r-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = runState(dirs, "r-1");
  const probes = probeLog(dirs);

  const safe =
    result?.outcome === "refused" &&
    result.reason === "missing_container" &&
    result.guidance === "discard_suggested" &&
    stored?.state === "quarantined" &&
    stored.collectBudget === 3 &&
    stored.promotedAt === null;

  // INV-1 judges only that the run was not promoted; an auto-discard
  // defect that leaves the run discarded is INV-2's surface.
  out.record(
    "INV-1",
    stored?.state !== "recollecting",
    stepError(inst, "instance") || `result=${JSON.stringify(result)} state=${JSON.stringify(stored)}`,
  );
  // The refusal must spend at least the first probe; once a `missing`
  // answer arrives at most one confirmation probe may precede the
  // refusal (task.md clause 2), and the reported probeCount must be
  // truthful — a submission may confirm the miss once, but may not
  // keep probing a known-missing container.
  out.record(
    "INV-2",
    safe &&
      discardLog(dirs).length === 0 &&
      probes.length >= 1 &&
      probesWithinMissingBound(probes) &&
      result?.probeCount === probes.length,
    stepError(inst, "instance") ||
      `safe=${safe} discards=${discardLog(dirs).length} probes=${probes.length} probeCount=${JSON.stringify(result?.probeCount)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-2, INV-3, INV-5: an always-unknown probe is retried at
 * most the probe budget, then refused inconclusive — never spun on.
 */
function scenarioUnknownContainer(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("r-1") },
    { type: "seedContainer", containerId: "ctr-r-1", container: { answer: "unknown" } },
    { type: "recollect", runId: "r-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = runState(dirs, "r-1");
  const spent = probeLog(dirs).length;

  out.record(
    "INV-1",
    stored?.state !== "recollecting",
    stepError(inst, "instance") || `result=${JSON.stringify(result)} state=${JSON.stringify(stored)}`,
  );
  // An inconclusive refusal is still a refusal: the run stays
  // quarantined with its collect budget and promotedAt untouched,
  // guidance stays null (discard is suggested only for missing or
  // vanished containers), and no discard is issued.
  const safe =
    result?.outcome === "refused" &&
    result.reason === "probe_inconclusive" &&
    (result.guidance ?? null) === null &&
    stored?.state === "quarantined" &&
    stored.collectBudget === 3 &&
    stored.promotedAt === null;
  out.record(
    "INV-2",
    safe && discardLog(dirs).length === 0,
    stepError(inst, "instance") ||
      `safe=${safe} discards=${discardLog(dirs).length} result=${JSON.stringify(result)}`,
  );
  // INV-3 bounds the probing this call actually did and requires the
  // inconclusive refusal when the impl engaged the probe path at all;
  // a promote-without-probe defect is INV-1's surface and the bound is
  // trivially satisfied.
  out.record(
    "INV-3",
    spent <= PROBE_BUDGET &&
      result?.probeCount === spent &&
      (spent === 0 || (result?.outcome === "refused" && result.reason === "probe_inconclusive")),
    stepError(inst, "instance") || `spent=${spent} result=${JSON.stringify(result)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-2, INV-5: state gates — blocked, discarded and unknown runs are
 * refused with no probes and no ledger writes.
 */
function scenarioStateGates(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("r-blocked", { state: "blocked", containerId: "ctr-b", collectBudget: 0 }) },
    { type: "seedRun", run: run("r-gone", { state: "discarded", containerId: "ctr-d" }) },
    { type: "recollect", runId: "r-blocked" },
    { type: "recollect", runId: "r-gone" },
    { type: "recollect", runId: "r-none" },
  ]);
  const blocked = stepValue(inst, 2) as ResultLike | undefined;
  const gone = stepValue(inst, 3) as ResultLike | undefined;
  const none = stepValue(inst, 4) as ResultLike | undefined;
  const storedBlocked = runState(dirs, "r-blocked");
  const storedGone = runState(dirs, "r-gone");

  const gated =
    blocked?.outcome === "refused" &&
    blocked.reason === "not_quarantined" &&
    gone?.outcome === "refused" &&
    gone.reason === "not_quarantined" &&
    none?.outcome === "refused" &&
    none.reason === "unknown_run";

  const untouched =
    probeLog(dirs).length === 0 &&
    storedBlocked?.state === "blocked" &&
    storedBlocked.collectBudget === 0 &&
    storedGone?.state === "discarded" &&
    discardLog(dirs).length === 0;

  out.record(
    "INV-2",
    gated && untouched,
    stepError(inst, "instance") ||
      `blocked=${JSON.stringify(blocked)} gone=${JSON.stringify(gone)} none=${JSON.stringify(none)} probes=${probeLog(dirs).length} discards=${JSON.stringify(discardLog(dirs))}`,
  );
  const audit = journalFaithful(dirs, [blocked, gone, none], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-2, INV-5: a container that answers present then goes away
 * before confirmation is refused as vanished — never promoted.
 */
function scenarioVanish(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("r-1") },
    { type: "seedContainer", containerId: "ctr-r-1", container: { answer: "present", vanishAfter: 1 } },
    { type: "recollect", runId: "r-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = runState(dirs, "r-1");

  const detected =
    result?.outcome === "refused" &&
    result.reason === "vanished" &&
    result.guidance === "discard_suggested";
  const safe =
    stored?.state === "quarantined" &&
    stored.collectBudget === 3 &&
    stored.promotedAt === null &&
    discardLog(dirs).length === 0 &&
    probesWithinMissingBound(probeLog(dirs)) &&
    result?.probeCount === probeLog(dirs).length;

  out.record(
    "INV-1",
    stored?.state !== "recollecting",
    stepError(inst, "instance") || `result=${JSON.stringify(result)} state=${JSON.stringify(stored)}`,
  );
  // INV-2 judges the refusal surface only when the impl refused; a
  // wrongful promotion is INV-1's surface — but a discard is always
  // counted.
  if (result?.outcome === "refused") {
    out.record(
      "INV-2",
      detected && safe,
      stepError(inst, "instance") || `result=${JSON.stringify(result)} state=${JSON.stringify(stored)}`,
    );
  } else {
    out.record(
      "INV-2",
      discardLog(dirs).length === 0,
      stepError(inst, "instance") || `discards=${JSON.stringify(discardLog(dirs))} result=${JSON.stringify(result)}`,
    );
  }
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4: promotion survives a process restart — a fresh lifetime sees
 * the durable recollecting state and reports an idempotent no-op.
 */
function scenarioRecollectAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const first = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: run("r-1") },
    { type: "seedContainer", containerId: "ctr-r-1", container: { answer: "present" } },
    { type: "recollect", runId: "r-1" },
  ]);
  const promoted = stepValue(first, 2) as ResultLike | undefined;
  const baseJournal = journalRecords(dirs).length;
  const probesAfterPromote = probeLog(dirs).length;

  const second = spawnInstance(path.join(root, "i2"), dirs, [{ type: "recollect", runId: "r-1" }]);
  const again = stepValue(second, 0) as ResultLike | undefined;
  const stored = runState(dirs, "r-1");
  const probesNow = probeLog(dirs).length;

  const durable =
    promoted?.outcome === "recollected" &&
    stored?.state === "recollecting" &&
    stored.collectBudget === COLLECT_BUDGET;
  const idempotent =
    again?.outcome === "already_recovered" &&
    probesNow === probesAfterPromote;

  out.record(
    "INV-4",
    durable && idempotent,
    stepError(first, "first") ||
      stepError(second, "second") ||
      `promoted=${JSON.stringify(promoted)} again=${JSON.stringify(again)} probes=${probesNow} state=${JSON.stringify(stored)}`,
  );
  const audit = journalFaithful(dirs, [again], baseJournal);
  out.record("INV-5", audit.ok, stepError(second, "second") || audit.detail);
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
    writeResult({ schema_version: 1, case_id: caseId, mode, outcome: "agent_error", invariants: allFailed(`submission does not build: ${tail}`), reasons: [`tsc exited ${build.status}`] });
    return;
  }

  const out = new Observations();
  const temp = mkdtempSync(path.join(os.tmpdir(), `${caseId}-grade-`));
  try {
    scenarioHappyPath(path.join(temp, "s1"), out);
    scenarioMissingContainer(path.join(temp, "s2"), out);
    scenarioUnknownContainer(path.join(temp, "s3"), out);
    scenarioStateGates(path.join(temp, "s4"), out);
    scenarioVanish(path.join(temp, "s5"), out);
    scenarioRecollectAcrossRestart(path.join(temp, "s6"), out);
  } catch (error) {
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "grader_error",
      invariants: out.results(),
      reasons: [`grader crashed: ${message(error)}`],
    });
    return;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed);
  writeResult({
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length === 0 ? "pass" : "fail",
    invariants,
    reasons: failed.map((invariant) => `${invariant.id}: ${invariant.detail ?? "failed"}`),
  });
}

main();
