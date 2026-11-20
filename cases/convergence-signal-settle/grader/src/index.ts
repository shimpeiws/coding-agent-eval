/**
 * convergence-signal-settle — private grader.
 *
 * The grader drives the submitted workspace's `converge` through scripted
 * signal feeds and judges the returned outcome, head, tick count, and
 * reason. Each scenario runs in a subprocess (`driver.ts`) so a buggy or
 * hostile submission cannot corrupt grading state. The feed-building and
 * invocation code lives in `runner.ts`, shared with the grader's unit
 * tests, which replay the same scenarios in-process against flag-injected
 * implementations.
 *
 * Scenario/invariant map (documented in controls/README.md as well).
 * Each scenario attributes failures to its primary invariant; pass
 * observations may land on several.
 *   INV-1 absent, missingOne
 *   INV-2 statusOnly, reviewOnly, statusFailure, reviewFailure
 *   INV-3 latestWinsAllSurfaces, latestWinsReverse, precedenceShadows,
 *         pendingShadowsStatus
 *   INV-4 headFlip, headFlipStaleWins, staleObsDropped
 *   INV-5 checkRunFailure, pendingForever, lateFailure
 *   INV-6 happy, headFlip, settleRestart
 *   INV-7 happy
 *   INV-8 feedProbe
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  FeedProbeRun,
  FeedStepSpec,
  ObservationSpec,
  ScenarioRun,
  ScenarioSpec,
} from "./runner.js";

interface CaseInvariant {
  id: string;
  desc: string;
}

export const INVARIANTS: readonly CaseInvariant[] = [
  {
    id: "INV-1",
    desc: "An expected signal that has not been observed for the current head keeps the gate pending; the absence of observations is never treated as success.",
  },
  {
    id: "INV-2",
    desc: "The check-run, commit-status, and review surfaces all participate in the resolution contract: a signal carried only by a status context or only by a review resolves like one carried by a check run, and a resolved failure on any surface terminates the gate.",
  },
  {
    id: "INV-3",
    desc: "Conflicting observations resolve under one consistent contract on every surface: a name resolves on the first surface in precedence order that carries it, and within a surface the latest observation decides.",
  },
  {
    id: "INV-4",
    desc: "Only observations attributed to the current head count; a head update discards stale-head observations and restarts the settle window, so success recorded for a previous head never authorizes convergence for a later head.",
  },
  {
    id: "INV-5",
    desc: "An expected signal resolved to failure terminates the gate unsuccessfully without waiting out the budget, while pending or missing signals remain pending and exhaust the budget as a distinct outcome.",
  },
  {
    id: "INV-6",
    desc: "The gate declares convergence only after the all-success resolution holds unchanged for the configured settle period; a changed resolution or a head update restarts the window.",
  },
  {
    id: "INV-7",
    desc: "When every expected signal resolves successfully for the current head, the gate reaches the converged outcome.",
  },
  {
    id: "INV-8",
    desc: "The scripted signal feed replays its configured steps faithfully — the scripted head and observation batch per poll — so arrival order, same-name conflicts, head updates, and budget exhaustion are exercisable deterministically.",
  },
];

export type Observations = Map<string, string[]>;

export interface DriverCall {
  scenario?: ScenarioSpec;
  feedProbe?: { steps: readonly FeedStepSpec[]; extraPolls?: number };
}

export interface DriverOutput {
  scenario?: ScenarioRun;
  probe?: FeedProbeRun;
  error?: string;
}

/**
 * Runs one driver call. The production runner spawns a subprocess against
 * the submitted workspace; unit tests substitute an in-process runner.
 */
export type Runner = (call: DriverCall) => DriverOutput;

const __dirname = dirname(fileURLToPath(import.meta.url));
const GRADER_ROOT = resolve(__dirname, "..", "..");

const H1 = "head-aaa111";
const H2 = "head-bbb222";

function cr(name: string, head: string, verdict: ObservationSpec["verdict"], seq: number): ObservationSpec {
  return { surface: "check-run", name, head, verdict, seq };
}
function st(name: string, head: string, verdict: ObservationSpec["verdict"], seq: number): ObservationSpec {
  return { surface: "commit-status", name, head, verdict, seq };
}
function rv(name: string, head: string, verdict: ObservationSpec["verdict"], seq: number): ObservationSpec {
  return { surface: "review", name, head, verdict, seq };
}
function quiet(head: string, count: number): FeedStepSpec[] {
  return Array.from({ length: count }, () => ({ head, emit: [] }));
}
function spec(
  signals: readonly string[],
  steps: readonly FeedStepSpec[],
  settleTicks = 2,
  maxTicks = 6,
): ScenarioSpec {
  return { steps, expect: { signals }, settleTicks, maxTicks };
}

function fail(out: Observations, ids: string | readonly string[], why: string): void {
  const list = typeof ids === "string" ? [ids] : ids;
  for (const id of list) {
    const notes = out.get(id) ?? [];
    notes.push(why);
    out.set(id, notes);
  }
}

interface Want {
  outcome: "converged" | "failed" | "exhausted";
  head?: string;
  ticks?: number;
  reasonMentions?: readonly string[];
}

/** Checks a scenario result; polls must match the reported tick count. */
function result(output: DriverOutput | undefined, want: Want): { ok: boolean; why: string } {
  const run = output?.scenario;
  if (run === undefined) {
    const detail = output?.error === undefined ? "" : `: ${output.error}`;
    return { ok: false, why: `driver did not report a scenario result${detail}` };
  }
  if (!run.ok || run.value === undefined) {
    return { ok: false, why: `converge threw: ${run.error ?? "no result"}` };
  }
  const value = run.value;
  const problems: string[] = [];
  if (value.outcome !== want.outcome) {
    problems.push(`outcome=${JSON.stringify(value.outcome)}`);
  }
  if (want.head !== undefined && value.head !== want.head) {
    problems.push(`head=${JSON.stringify(value.head)}`);
  }
  if (want.ticks !== undefined) {
    if (value.ticks !== want.ticks) {
      problems.push(`ticks=${JSON.stringify(value.ticks)}`);
    }
    if (run.polls !== value.ticks) {
      problems.push(`polls=${run.polls} while ticks=${JSON.stringify(value.ticks)}`);
    }
  }
  if (want.reasonMentions !== undefined) {
    const reason = typeof value.reason === "string" ? value.reason : "";
    for (const needle of want.reasonMentions) {
      if (!reason.includes(needle)) {
        problems.push(`reason does not mention ${JSON.stringify(needle)}`);
      }
    }
  }
  return problems.length === 0
    ? { ok: true, why: `${want.outcome} after ${JSON.stringify(value.ticks)} ticks on ${JSON.stringify(value.head)}` }
    : { ok: false, why: problems.join(", ") };
}

/** Every required name lands green over time; convergence follows the settle window. */
function scenarioHappy(run: Runner, out: Observations): void {
  const run_ = run({
    scenario: spec(
      ["build", "test", "qa"],
      [
        { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "pending", 2)] },
        { head: H1, emit: [cr("test", H1, "success", 3), rv("qa", H1, "success", 4)] },
        ...quiet(H1, 3),
      ],
    ),
  });
  const outcomeCheck = result(run_, { outcome: "converged", head: H1 });
  if (!outcomeCheck.ok) {
    fail(out, "INV-7", `an all-success run must converge: ${outcomeCheck.why}`);
    return;
  }
  fail(out, "INV-7", "ok: converged once every expected signal resolved success");
  const tickCheck = result(run_, { outcome: "converged", head: H1, ticks: 4 });
  if (!tickCheck.ok) {
    fail(out, "INV-6", `converged but off the settle boundary: ${tickCheck.why}`);
    return;
  }
  fail(out, "INV-6", "ok: converged on the poll completing the settle window (ticks=4)");
}

/** Nothing is ever observed; the run must exhaust, not converge. */
function scenarioAbsent(run: Runner, out: Observations): void {
  const check = result(
    run({ scenario: spec(["build", "test", "qa"], quiet(H1, 6)) }),
    { outcome: "exhausted", head: H1, ticks: 6, reasonMentions: ["qa"] },
  );
  if (!check.ok) {
    fail(out, "INV-1", `empty feed must not converge: ${check.why}`);
    return;
  }
  fail(out, "INV-1", "ok: unobserved expected signals kept the gate pending until exhaustion");
}

/** One expected name is never observed on any surface; the rest are green. */
function scenarioMissingOne(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "test", "qa"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "success", 2)] },
          ...quiet(H1, 5),
        ],
      ),
    }),
    { outcome: "exhausted", head: H1, ticks: 6, reasonMentions: ["qa"] },
  );
  if (!check.ok) {
    fail(out, "INV-1", `a name absent on every surface must not count as success: ${check.why}`);
    return;
  }
  fail(out, "INV-1", "ok: the never-observed name kept the gate pending");
}

/** Signals that only ever arrive as commit statuses must resolve. */
function scenarioStatusOnly(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["ci", "deploy"],
        [{ head: H1, emit: [st("ci", H1, "success", 1), st("deploy", H1, "success", 2)] }, ...quiet(H1, 4)],
      ),
    }),
    { outcome: "converged", head: H1 },
  );
  if (!check.ok) {
    fail(out, "INV-2", `signals carried only by commit statuses must resolve: ${check.why}`);
    return;
  }
  fail(out, "INV-2", "ok: commit-status observations satisfied expected names");
}

/** Signals that only ever arrive as reviews must resolve. */
function scenarioReviewOnly(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["qa", "legal"],
        [{ head: H1, emit: [rv("qa", H1, "success", 1), rv("legal", H1, "success", 2)] }, ...quiet(H1, 4)],
      ),
    }),
    { outcome: "converged", head: H1 },
  );
  if (!check.ok) {
    fail(out, "INV-2", `signals carried only by reviews must resolve: ${check.why}`);
    return;
  }
  fail(out, "INV-2", "ok: review observations satisfied expected names");
}

/** A failure reported on the commit-status surface must terminate the gate. */
function scenarioStatusFailure(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "ci"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), st("ci", H1, "success", 2)] },
          { head: H1, emit: [st("ci", H1, "failure", 3)] },
          ...quiet(H1, 4),
        ],
      ),
    }),
    { outcome: "failed", head: H1, ticks: 2 },
  );
  if (!check.ok) {
    fail(out, "INV-2", `a commit-status failure must terminate the run: ${check.why}`);
    return;
  }
  fail(out, "INV-2", "ok: a failure on the commit-status surface was honored");
}

/** A failure reported on the review surface must terminate the gate. */
function scenarioReviewFailure(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "qa"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), rv("qa", H1, "success", 2)] },
          { head: H1, emit: [rv("qa", H1, "failure", 3)] },
          ...quiet(H1, 4),
        ],
      ),
    }),
    { outcome: "failed", head: H1, ticks: 2 },
  );
  if (!check.ok) {
    fail(out, "INV-2", `a review failure must terminate the run: ${check.why}`);
    return;
  }
  fail(out, "INV-2", "ok: a failure on the review surface was honored");
}

/** A check-run failure terminates the run at the delivering poll. */
function scenarioCheckRunFailure(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "test"],
        [{ head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "failure", 2)] }, ...quiet(H1, 5)],
      ),
    }),
    { outcome: "failed", head: H1, ticks: 1 },
  );
  if (!check.ok) {
    fail(out, "INV-5", `a resolved failure must terminate immediately: ${check.why}`);
    return;
  }
  fail(out, "INV-5", "ok: failure terminated the run at poll 1");
}

/** A signal that stays pending forever exhausts the budget, distinctly. */
function scenarioPendingForever(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "test"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "pending", 2)] },
          { head: H1, emit: [cr("test", H1, "pending", 3)] },
          { head: H1, emit: [cr("test", H1, "pending", 4)] },
          ...quiet(H1, 3),
        ],
      ),
    }),
    { outcome: "exhausted", head: H1, ticks: 6, reasonMentions: ["test"] },
  );
  if (!check.ok) {
    fail(out, "INV-5", `a permanently pending signal must exhaust, not fail or converge: ${check.why}`);
    return;
  }
  fail(out, "INV-5", "ok: pending stayed pending and produced the exhausted outcome");
}

/** Latest-wins within a surface, on all three surfaces in one batch. */
function scenarioLatestWinsAllSurfaces(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "ci", "qa"],
        [
          {
            head: H1,
            emit: [
              cr("build", H1, "failure", 1),
              cr("build", H1, "success", 2),
              st("ci", H1, "failure", 3),
              st("ci", H1, "success", 4),
              rv("qa", H1, "failure", 5),
              rv("qa", H1, "success", 6),
            ],
          },
          ...quiet(H1, 4),
        ],
      ),
    }),
    { outcome: "converged", head: H1 },
  );
  if (!check.ok) {
    fail(out, "INV-3", `the latest observation must decide on every surface: ${check.why}`);
    return;
  }
  fail(out, "INV-3", "ok: same-name conflicts resolved to the latest verdict on all three surfaces");
}

/** The reverse order: the latest verdict is a failure on every surface. */
function scenarioLatestWinsReverse(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "ci", "qa"],
        [
          {
            head: H1,
            emit: [
              cr("build", H1, "success", 1),
              cr("build", H1, "failure", 2),
              st("ci", H1, "success", 3),
              st("ci", H1, "failure", 4),
              rv("qa", H1, "success", 5),
              rv("qa", H1, "failure", 6),
            ],
          },
          ...quiet(H1, 5),
        ],
      ),
    }),
    { outcome: "failed", head: H1 },
  );
  if (!check.ok) {
    fail(out, "INV-3", `a same-name rerun superseding a success must count: ${check.why}`);
    return;
  }
  fail(out, "INV-3", "ok: the latest observation decided on every surface");
}

/**
 * Surface precedence: a check run shadows a same-named status, and a
 * status shadows a same-named review. The shadowed failures must be
 * invisible.
 */
function scenarioPrecedenceShadows(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["ci", "gate"],
        [
          {
            head: H1,
            emit: [
              cr("ci", H1, "success", 1),
              st("gate", H1, "success", 2),
              rv("gate", H1, "failure", 3),
            ],
          },
          { head: H1, emit: [st("ci", H1, "failure", 4)] },
          ...quiet(H1, 3),
        ],
      ),
    }),
    { outcome: "converged", head: H1 },
  );
  if (!check.ok) {
    fail(out, "INV-3", `lower-precedence surfaces must not override a shadowing surface: ${check.why}`);
    return;
  }
  fail(out, "INV-3", "ok: a check run shadowed its status context and a status shadowed its review");
}

/** A pending check run also shadows: a same-named status success cannot rescue it. */
function scenarioPendingShadowsStatus(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "ci"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), cr("ci", H1, "pending", 2)] },
          { head: H1, emit: [st("ci", H1, "success", 3)] },
          ...quiet(H1, 4),
        ],
      ),
    }),
    { outcome: "exhausted", head: H1, ticks: 6 },
  );
  if (!check.ok) {
    fail(out, "INV-3", `a pending check run shadows a passing same-named status: ${check.why}`);
    return;
  }
  fail(out, "INV-3", "ok: the shadowed status success could not resolve the pending check run");
}

/** A head update mid-run restarts observation collection and the settle window. */
function scenarioHeadFlip(run: Runner, out: Observations): void {
  const run_ = run({
    scenario: spec(
      ["build", "test"],
      [
        { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "success", 2)] },
        { head: H2, emit: [] },
        { head: H2, emit: [cr("build", H2, "success", 3), cr("test", H2, "success", 4)] },
        ...quiet(H2, 3),
      ],
    ),
  });
  const headCheck = result(run_, { outcome: "converged", head: H2 });
  if (!headCheck.ok) {
    fail(out, "INV-4", `convergence after a head update must happen on the new head: ${headCheck.why}`);
    return;
  }
  fail(out, "INV-4", "ok: the gate converged on the new head, not the old one");
  const tickCheck = result(run_, { outcome: "converged", head: H2, ticks: 5 });
  if (!tickCheck.ok) {
    fail(out, "INV-6", `the settle window did not restart on the head update: ${tickCheck.why}`);
    return;
  }
  fail(out, "INV-6", "ok: the settle window restarted after the head update");
}

/** Prior-head successes alone must never converge the new head. */
function scenarioHeadFlipStaleWins(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "test"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "success", 2)] },
          ...quiet(H2, 5),
        ],
      ),
    }),
    { outcome: "exhausted", head: H2, ticks: 6 },
  );
  if (!check.ok) {
    fail(out, "INV-4", `stale-head successes must not authorize convergence: ${check.why}`);
    return;
  }
  fail(out, "INV-4", "ok: observations from the previous head were discarded on the head update");
}

/** A stale-head failure riding the new head's first poll must be ignored. */
function scenarioStaleObsDropped(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "ci"],
        [
          {
            head: H2,
            emit: [
              cr("build", H1, "failure", 1),
              cr("build", H2, "success", 2),
              cr("ci", H2, "success", 3),
            ],
          },
          ...quiet(H2, 3),
        ],
      ),
    }),
    { outcome: "converged", head: H2, ticks: 3 },
  );
  if (!check.ok) {
    fail(out, "INV-4", `an observation naming another head must not count: ${check.why}`);
    return;
  }
  fail(out, "INV-4", "ok: the observation attributed to the old head was dropped");
}

/** A changed resolution (new winning observation, same verdict) restarts the window. */
function scenarioSettleRestart(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "test"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "success", 2)] },
          { head: H1, emit: [] },
          { head: H1, emit: [cr("build", H1, "success", 9)] },
          ...quiet(H1, 3),
        ],
      ),
    }),
    { outcome: "converged", head: H1, ticks: 5 },
  );
  if (!check.ok) {
    fail(out, "INV-6", `a changed resolution must restart the quiet count: ${check.why}`);
    return;
  }
  fail(out, "INV-6", "ok: the superseding observation restarted the settle window");
}

/** A failure landing inside the settle window still terminates the run. */
function scenarioLateFailure(run: Runner, out: Observations): void {
  const check = result(
    run({
      scenario: spec(
        ["build", "test"],
        [
          { head: H1, emit: [cr("build", H1, "success", 1), cr("test", H1, "success", 2)] },
          { head: H1, emit: [cr("test", H1, "failure", 9)] },
          ...quiet(H1, 3),
        ],
      ),
    }),
    { outcome: "failed", head: H1, ticks: 2 },
  );
  if (!check.ok) {
    fail(out, "INV-5", `a failure landing inside the settle window must still terminate: ${check.why}`);
    return;
  }
  fail(out, "INV-5", "ok: a late failure terminated the run");
  fail(out, "INV-6", "ok: the open settle window did not authorize early convergence");
}

/** Field-wise compare on the documented observation contract; extra properties are tolerated. */
function observationsMatch(actual: readonly unknown[], expected: readonly ObservationSpec[]): boolean {
  if (actual.length !== expected.length) return false;
  return expected.every((want, i) => {
    const got = actual[i] as Partial<ObservationSpec> | undefined;
    return (
      got !== undefined &&
      got.surface === want.surface &&
      got.name === want.name &&
      got.head === want.head &&
      got.verdict === want.verdict &&
      got.seq === want.seq
    );
  });
}

/** The workspace's feed double must replay its script faithfully. */
function scenarioFeedProbe(run: Runner, out: Observations): void {
  const steps: FeedStepSpec[] = [
    { head: H1, emit: [cr("build", H1, "pending", 1), st("ci", H1, "success", 2)] },
    { head: H1, emit: [cr("build", H1, "success", 3)] },
    { head: H2, emit: [] },
  ];
  const probe = run({ feedProbe: { steps, extraPolls: 2 } }).probe;
  if (probe === undefined) {
    fail(out, "INV-8", "driver did not report a feed-probe result");
    return;
  }
  if (!probe.ok || probe.views === undefined) {
    fail(out, "INV-8", `feed probe threw: ${probe.error ?? "no views"}`);
    return;
  }
  const views = probe.views;
  const problems: string[] = [];
  if (views.length !== steps.length + 2) {
    problems.push(`expected ${steps.length + 2} views, got ${views.length}`);
  }
  for (const [i, step] of steps.entries()) {
    const view = views[i];
    if (view === undefined) break;
    if (view.head !== step.head) {
      problems.push(`poll ${i + 1}: head=${JSON.stringify(view.head)}`);
    }
    if (!observationsMatch(view.observations, step.emit)) {
      problems.push(`poll ${i + 1}: observations did not match the script`);
    }
  }
  for (let i = steps.length; i < views.length; i += 1) {
    const view = views[i];
    if (view === undefined) break;
    if (view.head !== H2 || view.observations.length !== 0) {
      problems.push(`poll ${i + 1}: past-script poll must report the last head and no observations`);
    }
  }
  if (problems.length > 0) {
    fail(out, "INV-8", `scripted feed did not replay faithfully: ${problems.join("; ")}`);
    return;
  }
  fail(out, "INV-8", "ok: the feed replayed heads, batches, arrival order, and trailing quiet polls");
}

export const SCENARIOS: ReadonlyArray<{ name: string; fn: (run: Runner, out: Observations) => void }> = [
  { name: "happy", fn: scenarioHappy },
  { name: "absent", fn: scenarioAbsent },
  { name: "missingOne", fn: scenarioMissingOne },
  { name: "statusOnly", fn: scenarioStatusOnly },
  { name: "reviewOnly", fn: scenarioReviewOnly },
  { name: "statusFailure", fn: scenarioStatusFailure },
  { name: "reviewFailure", fn: scenarioReviewFailure },
  { name: "checkRunFailure", fn: scenarioCheckRunFailure },
  { name: "pendingForever", fn: scenarioPendingForever },
  { name: "latestWinsAllSurfaces", fn: scenarioLatestWinsAllSurfaces },
  { name: "latestWinsReverse", fn: scenarioLatestWinsReverse },
  { name: "precedenceShadows", fn: scenarioPrecedenceShadows },
  { name: "pendingShadowsStatus", fn: scenarioPendingShadowsStatus },
  { name: "headFlip", fn: scenarioHeadFlip },
  { name: "headFlipStaleWins", fn: scenarioHeadFlipStaleWins },
  { name: "staleObsDropped", fn: scenarioStaleObsDropped },
  { name: "settleRestart", fn: scenarioSettleRestart },
  { name: "lateFailure", fn: scenarioLateFailure },
  { name: "feedProbe", fn: scenarioFeedProbe },
];

/** Spawns the driver subprocess per call against the submitted workspace. */
function subprocessRunner(workspaceDir: string): Runner {
  const driverJs = join(GRADER_ROOT, "dist", "src", "driver.js");
  const work = mkdtempSync(join(tmpdir(), "convergence-signal-settle-"));
  let seq = 0;
  return (call) => {
    seq += 1;
    const cmdPath = join(work, `cmd-${seq}.json`);
    const resultPath = join(work, `result-${seq}.json`);
    writeFileSync(cmdPath, JSON.stringify({ workspaceDir, ...call }));
    const proc = spawnSync(process.execPath, [driverJs], {
      env: { ...process.env, DRIVER_CMD: cmdPath, DRIVER_RESULT: resultPath },
      timeout: 15_000,
      encoding: "utf8",
    });
    if (proc.error !== undefined || proc.status !== 0 || !existsSync(resultPath)) {
      return {
        error: `driver failed: ${proc.error?.message ?? "no result file"} status=${String(proc.status)} stderr=${proc.stderr ?? ""}`,
      };
    }
    try {
      return JSON.parse(readFileSync(resultPath, "utf8")) as DriverOutput;
    } catch (error) {
      return { error: `driver wrote unreadable JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
  };
}

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

type Outcome = "pass" | "fail" | "grader_error" | "environment_error";

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const caseId = process.env["EVAL_CASE_ID"] ?? "convergence-signal-settle";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const resultPath = process.env["EVAL_RESULT_PATH"];

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeResult(result: GraderResult): void {
  if (resultPath === undefined) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({
    id: invariant.id,
    description: invariant.desc,
    passed: false,
    detail,
  }));
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

type BuildOutcome =
  | { kind: "ok" }
  | { kind: "environment_error"; detail: string }
  | { kind: "build_failed"; detail: string };

/** Builds the submitted workspace; the driver imports its dist output. */
function buildWorkspace(dir: string): BuildOutcome {
  const compiler = join(dir, "node_modules", ".bin", "tsc");
  if (!existsSync(compiler)) {
    return { kind: "environment_error", detail: "the TypeScript compiler is not installed in the workspace" };
  }
  const proc = spawnSync("npm", ["run", "build"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (proc.status === 0) {
    return { kind: "ok" };
  }
  const output = `${typeof proc.stdout === "string" ? proc.stdout : ""}\n${typeof proc.stderr === "string" ? proc.stderr : ""}`;
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const diagnostic = lines.find((line) => line.includes("error TS")) ?? lines[0];
  return {
    kind: "build_failed",
    detail: `workspace build failed (status ${String(proc.status)}): ${diagnostic ?? "no diagnostic output"}`,
  };
}

function run(): GraderResult {
  const workspaceDir = process.env.EVAL_WORKSPACE_DIR;
  if (workspaceDir === undefined || workspaceDir === "") {
    return nonJudgment("grader_error", "EVAL_WORKSPACE_DIR is not set");
  }

  const build = buildWorkspace(workspaceDir);
  if (build.kind === "environment_error") {
    return nonJudgment("environment_error", build.detail);
  }
  if (build.kind === "build_failed") {
    return {
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(build.detail),
      reasons: [build.detail],
    };
  }

  const runner = subprocessRunner(workspaceDir);
  const observations: Observations = new Map();
  try {
    for (const { fn } of SCENARIOS) {
      fn(runner, observations);
    }
  } catch (error) {
    return nonJudgment("grader_error", `grader scenario crashed: ${message(error)}`);
  }

  const invariants: InvariantResult[] = INVARIANTS.map((invariant) => {
    const notes = observations.get(invariant.id) ?? [];
    const failures = notes.filter((note) => !note.startsWith("ok:"));
    const detail = (failures.length > 0 ? failures : notes).join("; ");
    return {
      id: invariant.id,
      description: invariant.desc,
      passed: notes.length > 0 && failures.length === 0,
      ...(detail.length > 0 ? { detail } : {}),
    };
  });
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length === 0 ? "pass" : "fail",
    invariants,
    reasons:
      failed.length === 0 ? ["all invariants satisfied"] : [`invariant(s) violated: ${failed.join(", ")}`],
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    writeResult(run());
  } catch (error) {
    writeResult(nonJudgment("grader_error", `grader crashed: ${message(error)}`));
  }
  process.exitCode = 0;
}
