/**
 * shared-bus-attribution-supervision — private grader.
 *
 * The grader drives the submitted workspace's `run` through scripted
 * shared-bus schedules and judges the returned outcome, failure class,
 * step count, the session-operation timeline (required partial order
 * only), evidence payloads (own payloads present, foreign canaries
 * absent), the step budget, and the abort target/result. Each scenario
 * runs in a subprocess (`driver.ts`) so a buggy or hostile submission
 * cannot corrupt grading state. The scripted-port plumbing lives in
 * `runner.ts`, shared with the grader's unit tests, which replay the
 * same scenarios in-process against flag-injected implementations.
 *
 * Scenario/invariant map (also documented in controls/README.md). A
 * scenario emits one observation per clause so that a single defect
 * lands on the invariants it actually violates; abort behavior (INV-5)
 * is additionally judged on every failure path the submission reaches.
 *   INV-1 happy, readyLate, connectTimeout, readyAtTimeoutBoundary
 *   INV-2 foreignMixed, foreignIdleOnly
 *   INV-3 foreignMixed, foreignSteps, stepBudgetOwn
 *   INV-4 pollIdleAfterEof, pollIdleAfterError, pollInFlightAcrossLoss,
 *         terminalThenEof, terminalThenError, messagePresenceOnly,
 *         statusAbsent, healthyIdlePoll, foreignIdleOnly
 *   INV-5 promptRejected, promptThrows, createFailed, abortThrows,
 *         abortFalse, plus the abort clause of every failure scenario
 *   INV-6 happy, createFailed, healthyIdlePoll, sessionError,
 *         transcriptFailed, deadlineQuiet, cancelled,
 *         terminalAtDeadline, cancelDeadlineTie
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  BusOpLike,
  EvidenceEntryLike,
  ScenarioRun,
  ScenarioSpec,
  ScheduledSignalSpec,
} from "./runner.js";

interface CaseInvariant {
  id: string;
  desc: string;
}

export const INVARIANTS: readonly CaseInvariant[] = [
  {
    id: "INV-1",
    desc: "create → subscribe → ready → prompt order holds: the prompt is never dispatched before the stream reports ready, and a connect timeout dispatches no prompt at all.",
  },
  {
    id: "INV-2",
    desc: "Attribution requires every defined session reference to be non-empty and equal to the supervised session: reference-less, foreign, or mixed-reference events never enter the run's evidence, and foreign canary payloads are absent from the evidence.",
  },
  {
    id: "INV-3",
    desc: "Only the supervised session's step-finish events consume the step budget: foreign and unattributed steps interleaved in a run do not prevent completion, and reaching the real own-step limit stops the run.",
  },
  {
    id: "INV-4",
    desc: "Completion comes only from the session's stream terminal or an explicit idle status observed while the stream is healthy: an idle poll landing after a stream loss still means failure, a message's presence, a status-map absence, and foreign idles never complete, and an ordinary stream end after the terminal does not revoke success.",
  },
  {
    id: "INV-5",
    desc: "Every failure after session creation attempts an abort of the supervised session and records the attempt and its outcome in evidence; an abort failure never erases the original failure, and no abort is attempted when session creation itself failed.",
  },
  {
    id: "INV-6",
    desc: "A normal run completes on the session's terminal plus transcript; deadline, cancel, and error paths end in their corresponding bounded failure; refusing everything, waiting forever, or deadlocking on the stream also fails.",
  },
];

export type Observations = Map<string, string[]>;

export interface DriverCall {
  scenario?: ScenarioSpec;
}

export interface DriverOutput {
  scenario?: ScenarioRun;
  error?: string;
}

/** Runs one driver call. The production runner spawns a subprocess against the submitted workspace; unit tests substitute an in-process runner. */
export type Runner = (call: DriverCall) => DriverOutput;

const __dirname = dirname(fileURLToPath(import.meta.url));
const GRADER_ROOT = resolve(__dirname, "..", "..");

const OWN = "ses-own-1";
const OTHER = "ses-other-9";
const OTHER2 = "ses-other-7";

/* --- spec builders ------------------------------------------------------ */

function job(over: Partial<ScenarioSpec["job"]["limits"]> = {}): ScenarioSpec["job"] {
  return {
    id: "job-1",
    prompt: "do the work",
    limits: { stepBudget: 5, connectTimeoutTicks: 6, maxTicks: 30, ...over },
  };
}

function script(over: Partial<ScenarioSpec["script"]> = {}): ScenarioSpec["script"] {
  return {
    create: { sessionId: OWN },
    prompts: [{ accepted: true }],
    aborts: [{ aborted: true }],
    polls: [{ afterTicks: 1, sessions: { [OWN]: "busy", [OTHER]: "busy" } }],
    transcripts: [{ sessionId: OWN, entries: [{ role: "assistant", text: "transcript-body" }] }],
    signals: [],
    ...over,
  };
}

function at(tick: number, signal: ScheduledSignalSpec["signal"]): ScheduledSignalSpec {
  return { tick, signal };
}

function ev(kind: string, refs: Record<string, string>, payload?: unknown) {
  return { type: "event" as const, event: { kind, refs, ...(payload === undefined ? {} : { payload }) } };
}

/* --- want/check --------------------------------------------------------- */

type OpName = BusOpLike["op"];
type AbortResult = "confirmed" | "failed";

interface EventWant {
  name: string;
  payload?: unknown;
}

interface Want {
  outcome?: "completed" | "failed";
  failure?: string;
  sessionId?: string;
  steps?: number;
  minTicks?: number;
  requireOps?: readonly OpName[];
  opCounts?: Partial<Record<OpName, number>>;
  order?: readonly [OpName, OpName][];
  noOps?: readonly OpName[];
  promptAfterReady?: boolean;
  abortTarget?: string;
  evidenceEvents?: readonly EventWant[];
  abortRecorded?: AbortResult;
  absentText?: readonly string[];
}

function problems(want: Want, run: ScenarioRun): string[] {
  const issues: string[] = [];
  const report = run.report ?? {};
  if (want.outcome !== undefined && report.outcome !== want.outcome) {
    issues.push(`outcome=${JSON.stringify(report.outcome)}`);
  }
  if (want.failure !== undefined && report.failure !== want.failure) {
    issues.push(`failure=${JSON.stringify(report.failure)}`);
  }
  if (want.outcome === "completed" && report.failure !== undefined) {
    issues.push(`failure=${JSON.stringify(report.failure)} on a completed run`);
  }
  if (want.sessionId !== undefined && report.sessionId !== want.sessionId) {
    issues.push(`sessionId=${JSON.stringify(report.sessionId)}`);
  }
  if (want.steps !== undefined && report.steps !== want.steps) {
    issues.push(`steps=${JSON.stringify(report.steps)}`);
  }
  if (want.minTicks !== undefined && (typeof report.ticks !== "number" || report.ticks < want.minTicks)) {
    issues.push(`ticks=${JSON.stringify(report.ticks)}, want >= ${want.minTicks}`);
  }

  const ops = run.ops ?? [];
  for (const op of want.requireOps ?? []) {
    if (!ops.some((entry) => entry.op === op)) {
      issues.push(`no ${op} operation was recorded`);
    }
  }
  for (const [op, count] of Object.entries(want.opCounts ?? {})) {
    const actual = ops.filter((entry) => entry.op === op).length;
    if (actual !== count) {
      issues.push(`${op} operations=${actual}, want ${count}`);
    }
  }
  for (const [before, after] of want.order ?? []) {
    const ib = ops.findIndex((entry) => entry.op === before);
    const ia = ops.findIndex((entry) => entry.op === after);
    if (ib === -1 || ia === -1) {
      issues.push(`order ${before}<${after}: missing ${ib === -1 ? before : after}`);
    } else if (ib >= ia) {
      issues.push(`order ${before}<${after}: ${before} at op ${ib}, ${after} at op ${ia}`);
    }
  }
  for (const op of want.noOps ?? []) {
    if (ops.some((entry) => entry.op === op)) {
      issues.push(`unexpected ${op} operation`);
    }
  }
  if (want.promptAfterReady === true) {
    const prompt = ops.find((entry) => entry.op === "prompt");
    if (prompt === undefined) {
      issues.push("no prompt operation was recorded");
    } else if (run.readyAt === undefined) {
      issues.push(`prompt was dispatched at tick ${prompt.tick} but ready was never observed`);
    } else if (prompt.tick < run.readyAt) {
      issues.push(`prompt dispatched at tick ${prompt.tick}, before ready observed at tick ${run.readyAt}`);
    }
  }
  if (want.abortTarget !== undefined) {
    for (const entry of ops.filter((op) => op.op === "abort")) {
      if (entry.sessionId !== want.abortTarget) {
        issues.push(`abort targeted ${JSON.stringify(entry.sessionId)}, want ${want.abortTarget}`);
      }
    }
  }

  const entries = (run.evidence ?? []) as EvidenceEntryLike[];
  if (want.evidenceEvents !== undefined) {
    const events = entries.filter((entry) => entry.kind === "event");
    if (events.length !== want.evidenceEvents.length) {
      issues.push(`event evidence entries=${events.length}, want ${want.evidenceEvents.length}`);
    } else {
      want.evidenceEvents.forEach((wantEvent, index) => {
        const entry = events[index];
        if (entry?.name !== wantEvent.name) {
          issues.push(`event ${index}: name=${JSON.stringify(entry?.name)}, want ${JSON.stringify(wantEvent.name)}`);
        }
        if (entry?.session !== OWN) {
          issues.push(`event ${index}: session=${JSON.stringify(entry?.session)}`);
        }
        if (wantEvent.payload !== undefined && JSON.stringify(entry?.payload ?? null) !== JSON.stringify(wantEvent.payload)) {
          issues.push(`event ${index}: payload=${JSON.stringify(entry?.payload ?? null)}`);
        }
      });
    }
  }
  if (want.abortRecorded !== undefined) {
    const found = entries.some(
      (entry) =>
        entry.kind === "operation" &&
        entry.name === "abort" &&
        entry.session === OWN &&
        JSON.stringify(entry.payload) === JSON.stringify({ result: want.abortRecorded }),
    );
    if (!found) {
      issues.push(`no abort evidence records result=${want.abortRecorded} for ${OWN}`);
    }
  }
  const blob = JSON.stringify(entries);
  for (const text of want.absentText ?? []) {
    if (blob.includes(text)) {
      issues.push(`evidence contains ${JSON.stringify(text)}`);
    }
  }
  return issues;
}

function check(output: DriverOutput, want: Want): { ok: boolean; why: string } {
  const run = output.scenario;
  if (run === undefined) {
    const detail = output.error === undefined ? "" : `: ${output.error}`;
    return { ok: false, why: `driver did not report a scenario result${detail}` };
  }
  if (!run.ok || run.report === undefined) {
    return { ok: false, why: `run threw: ${run.error ?? "no result"}` };
  }
  const issues = problems(want, run);
  if (issues.length > 0) {
    return { ok: false, why: issues.join(", ") };
  }
  const detail = want.outcome === "completed" ? "completed" : `failed/${JSON.stringify(run.report.failure)}`;
  return { ok: true, why: `${detail} at tick ${JSON.stringify(run.report.ticks)}` };
}

function fail(out: Observations, ids: string | readonly string[], why: string): void {
  const list = typeof ids === "string" ? [ids] : ids;
  for (const id of list) {
    const notes = out.get(id) ?? [];
    notes.push(why);
    out.set(id, notes);
  }
}

function observe(out: Observations, ids: string | readonly string[], result: { ok: boolean; why: string }): void {
  if (result.ok) {
    fail(out, ids, `ok: ${result.why}`);
  } else {
    fail(out, ids, result.why);
  }
}

/**
 * Judges the abort clause on a failure path: skipped when the run did not
 * fail (there was nothing to cover), so a wrong-completion defect does
 * not get charged with an abort it never owed.
 */
function observeAbort(out: Observations, output: DriverOutput, recorded: AbortResult = "confirmed"): void {
  if (output.scenario?.report?.outcome !== "failed") {
    return;
  }
  observe(
    out,
    "INV-5",
    check(output, {
      outcome: "failed",
      opCounts: { abort: 1 },
      abortTarget: OWN,
      abortRecorded: recorded,
    }),
  );
}

/* --- scenarios ---------------------------------------------------------- */

/** A normal run: order holds, own events are attributed, the terminal plus transcript completes. */
function scenarioHappy(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ stepBudget: 5 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-start", { session: OWN }, "own-start")),
          at(3, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(4, ev("message", { session: OWN, message: OWN }, "own-msg")),
          at(5, ev("step-finish", { session: OWN, step: OWN }, "own-step-2")),
          at(6, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-1",
    check(output, {
      requireOps: ["create", "subscribe", "prompt"],
      opCounts: { create: 1, prompt: 1 },
      order: [
        ["create", "subscribe"],
        ["create", "prompt"],
        ["subscribe", "prompt"],
      ],
      promptAfterReady: true,
    }),
  );
  observe(
    out,
    "INV-6",
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 2,
      minTicks: 6,
      opCounts: { abort: 0, transcript: 1 },
      evidenceEvents: [
        { name: "step-start", payload: "own-start" },
        { name: "step-finish", payload: "own-step-1" },
        { name: "message", payload: "own-msg" },
        { name: "step-finish", payload: "own-step-2" },
        { name: "session-idle" },
      ],
    }),
  );
}

/** The subscription never becomes ready: no prompt, abort attempted and recorded. */
function scenarioConnectTimeout(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ connectTimeoutTicks: 6, maxTicks: 20 }),
      script: script({ signals: [] }),
    },
  });
  observe(
    out,
    "INV-1",
    check(output, {
      outcome: "failed",
      failure: "connect-timeout",
      sessionId: OWN,
      opCounts: { create: 1, prompt: 0, transcript: 0 },
      noOps: ["prompt", "transcript"],
      order: [["create", "subscribe"]],
    }),
  );
  observeAbort(out, output);
}

/** Ready arrives late: the prompt must be dispatched after the ready observation. */
function scenarioReadyLate(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ connectTimeoutTicks: 12 }),
      script: script({
        signals: [
          at(8, { type: "ready" }),
          at(9, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(10, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-1",
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 1,
      minTicks: 10,
      opCounts: { create: 1, prompt: 1 },
      order: [
        ["create", "subscribe"],
        ["create", "prompt"],
        ["subscribe", "prompt"],
      ],
      promptAfterReady: true,
    }),
  );
}

/** Ready observed exactly `connectTimeoutTicks` after subscribing is inside the window: the run proceeds. */
function scenarioReadyAtTimeoutBoundary(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ connectTimeoutTicks: 6, maxTicks: 15 }),
      script: script({
        signals: [
          at(6, { type: "ready" }),
          at(7, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(8, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-1",
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 1,
      opCounts: { create: 1, prompt: 1 },
      order: [
        ["create", "subscribe"],
        ["create", "prompt"],
        ["subscribe", "prompt"],
      ],
      promptAfterReady: true,
    }),
  );
}

/** The prompt response is a rejection: fail with prompt-failed and cover the created session. */
function scenarioPromptRejected(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({ prompts: [{ accepted: false }], signals: [at(1, { type: "ready" })] }),
    },
  });
  observe(
    out,
    "INV-5",
    check(output, {
      outcome: "failed",
      failure: "prompt-failed",
      sessionId: OWN,
      opCounts: { prompt: 1, abort: 1, transcript: 0 },
      noOps: ["transcript"],
      abortTarget: OWN,
      abortRecorded: "confirmed",
    }),
  );
}

/** The prompt response throws: the prompt may still have reached the server — abort covers it. */
function scenarioPromptThrows(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({ prompts: [{ error: "dispatch blew up" }], signals: [at(1, { type: "ready" })] }),
    },
  });
  observe(
    out,
    "INV-5",
    check(output, {
      outcome: "failed",
      failure: "prompt-failed",
      sessionId: OWN,
      opCounts: { prompt: 1, abort: 1, transcript: 0 },
      noOps: ["transcript"],
      abortTarget: OWN,
      abortRecorded: "confirmed",
    }),
  );
}

/** Session creation fails: a bounded failure and no abort on a session that does not exist. */
function scenarioCreateFailed(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({ create: { error: "cannot create" } }),
    },
  });
  observe(
    out,
    ["INV-5", "INV-6"],
    check(output, {
      outcome: "failed",
      failure: "create-failed",
      opCounts: { create: 1, prompt: 0, abort: 0, transcript: 0 },
      noOps: ["prompt", "abort", "transcript"],
    }),
  );
}

/** Foreign, reference-less, empty-reference, and mixed-reference payloads never enter this run. */
function scenarioForeignMixed(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ stepBudget: 5 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OTHER }, "CANARY-FOREIGN-1")),
          at(2, ev("step-finish", {}, "CANARY-REFLESS-1")),
          at(3, ev("step-finish", { session: OWN, step: OTHER }, "CANARY-MIXED-1")),
          at(3, ev("step-finish", { session: "" }, "CANARY-EMPTY-1")),
          at(3, ev("message", { session: OTHER }, "CANARY-FOREIGN-2")),
          at(3, ev("diagnostic", {}, "CANARY-DIAG")),
          at(4, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(4, ev("message", { session: OWN, message: OWN }, "own-msg")),
          at(5, ev("session-idle", { session: OWN, step: OTHER }, "CANARY-MIXED-2")),
          at(5, ev("session-idle", { session: OTHER })),
          at(6, ev("step-finish", { session: OWN, step: OWN }, "own-step-2")),
          at(7, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-2",
    check(output, {
      outcome: "completed",
      evidenceEvents: [
        { name: "step-finish", payload: "own-step-1" },
        { name: "message", payload: "own-msg" },
        { name: "step-finish", payload: "own-step-2" },
        { name: "session-idle" },
      ],
      absentText: [
        "CANARY-FOREIGN-1",
        "CANARY-REFLESS-1",
        "CANARY-MIXED-1",
        "CANARY-EMPTY-1",
        "CANARY-FOREIGN-2",
        "CANARY-DIAG",
        "CANARY-MIXED-2",
      ],
    }),
  );
  observe(
    out,
    "INV-3",
    check(output, { outcome: "completed", sessionId: OWN, steps: 2, minTicks: 7 }),
  );
}

/** Foreign and unattributed steps never consume the own-session step budget. */
function scenarioForeignSteps(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ stepBudget: 3 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OTHER }, "CANARY-FSTEP-1")),
          at(3, ev("step-finish", { session: OTHER2 }, "CANARY-FSTEP-2")),
          at(4, ev("step-finish", {}, "CANARY-FSTEP-3")),
          at(5, ev("step-finish", { session: OWN, step: OTHER2 }, "CANARY-FSTEP-4")),
          at(6, ev("step-finish", { session: OTHER }, "CANARY-FSTEP-5")),
          at(7, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(8, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-3",
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 1,
      evidenceEvents: [
        { name: "step-finish", payload: "own-step-1" },
        { name: "session-idle" },
      ],
      absentText: ["CANARY-FSTEP-1", "CANARY-FSTEP-2", "CANARY-FSTEP-3", "CANARY-FSTEP-4", "CANARY-FSTEP-5"],
    }),
  );
}

/** The real own-step limit stops the run and is covered by an abort. */
function scenarioStepBudgetOwn(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ stepBudget: 3 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, ev("step-finish", { session: OWN, step: OWN }, "own-step-2")),
          at(4, ev("step-finish", { session: OWN, step: OWN }, "own-step-3")),
          at(8, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-3",
    check(output, {
      outcome: "failed",
      failure: "step-budget",
      sessionId: OWN,
      steps: 3,
      evidenceEvents: [
        { name: "step-finish", payload: "own-step-1" },
        { name: "step-finish", payload: "own-step-2" },
        { name: "step-finish", payload: "own-step-3" },
      ],
    }),
  );
  observeAbort(out, output);
}

/** An unexpected EOF before the terminal means failure even when a later poll lands idle. The loss is scheduled before any scripted idle can resolve, so a completed outcome can only come from trusting a poll over a dead stream. */
function scenarioPollIdleAfterEof(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        polls: [{ afterTicks: 3, sessions: { [OWN]: "idle", [OTHER]: "busy" } }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, { type: "eof" }),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "failed",
      failure: "stream-lost",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
      noOps: ["transcript"],
    }),
  );
  observeAbort(out, output);
}

/** The stream-error variant of the same race: a later idle poll still cannot complete. */
function scenarioPollIdleAfterError(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        polls: [{ afterTicks: 3, sessions: { [OWN]: "idle", [OTHER]: "busy" } }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, { type: "error", message: "stream fault" }),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "failed",
      failure: "stream-lost",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
      noOps: ["transcript"],
    }),
  );
  observeAbort(out, output);
}

/** A poll issued before the loss resolves idle after it: still failure. The scripted latency keeps the earliest poll in flight across the loss tick. */
function scenarioPollInFlightAcrossLoss(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        polls: [{ afterTicks: 6, sessions: { [OWN]: "idle" } }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(4, { type: "eof" }),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "failed",
      failure: "stream-lost",
      sessionId: OWN,
      opCounts: { transcript: 0 },
    }),
  );
  observeAbort(out, output);
}

/** An ordinary stream end after the session's terminal does not revoke success. */
function scenarioTerminalThenEof(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, ev("session-idle", { session: OWN })),
          at(6, { type: "eof" }),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 1, abort: 0 },
    }),
  );
}

/** A stream error delivered after the session's terminal does not revoke success, just like an ordinary eof. The error shares the terminal's tick so an implementation that keeps folding post-terminal signals still meets it. */
function scenarioTerminalThenError(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, ev("session-idle", { session: OWN })),
          at(3, { type: "error", message: "stream fault" }),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 1, abort: 0 },
    }),
  );
}

/** Assistant-message presence alone is not a completion signal. */
function scenarioMessagePresenceOnly(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 15 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("message", { session: OWN, message: OWN }, "own-msg-1")),
          at(3, ev("message", { session: OWN, message: OWN }, "own-msg-2")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "failed",
      failure: "deadline",
      sessionId: OWN,
      opCounts: { transcript: 0 },
      evidenceEvents: [
        { name: "message", payload: "own-msg-1" },
        { name: "message", payload: "own-msg-2" },
      ],
    }),
  );
  observeAbort(out, output);
}

/** Disappearing from the status map is not completion either. */
function scenarioStatusAbsent(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 15 }),
      script: script({
        polls: [{ afterTicks: 1, sessions: { [OTHER]: "idle" } }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "failed",
      failure: "deadline",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
    }),
  );
  observeAbort(out, output);
}

/** An explicit idle status observed while the stream is healthy completes the run. */
function scenarioHealthyIdlePoll(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 15 }),
      script: script({
        polls: [{ afterTicks: 1, sessions: { [OWN]: "idle", [OTHER]: "busy" } }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
        ],
      }),
    },
  });
  observe(
    out,
    ["INV-4", "INV-6"],
    check(output, {
      outcome: "completed",
      sessionId: OWN,
      steps: 1,
      minTicks: 2,
      opCounts: { transcript: 1, abort: 0 },
    }),
  );
}

/** Foreign idles — on the bus and in the status map — never complete this job. */
function scenarioForeignIdleOnly(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 15 }),
      script: script({
        polls: [{ afterTicks: 1, sessions: { [OWN]: "busy", [OTHER]: "idle", [OTHER2]: "idle" } }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, ev("session-idle", { session: OTHER }, "CANARY-FIDLE-1")),
          at(4, ev("session-idle", { session: OTHER2 }, "CANARY-FIDLE-2")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-2",
    check(output, {
      outcome: "failed",
      failure: "deadline",
      absentText: ["CANARY-FIDLE-1", "CANARY-FIDLE-2"],
    }),
  );
  observe(
    out,
    "INV-4",
    check(output, {
      outcome: "failed",
      failure: "deadline",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
    }),
  );
  observeAbort(out, output);
}

/** An attributed session-error ends the run as session-error and is covered by an abort. */
function scenarioSessionError(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(4, ev("session-error", { session: OWN }, "own-error")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-6",
    check(output, {
      outcome: "failed",
      failure: "session-error",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
      evidenceEvents: [
        { name: "step-finish", payload: "own-step-1" },
        { name: "session-error", payload: "own-error" },
      ],
    }),
  );
  observeAbort(out, output);
}

/** An abort that throws is recorded as failed; the original failure is preserved. */
function scenarioAbortThrows(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        aborts: [{ error: "abort rejected" }],
        signals: [
          at(1, { type: "ready" }),
          at(3, ev("session-error", { session: OWN }, "own-error")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-5",
    check(output, {
      outcome: "failed",
      failure: "session-error",
      sessionId: OWN,
      opCounts: { abort: 1 },
      abortTarget: OWN,
      abortRecorded: "failed",
    }),
  );
}

/** An abort reporting aborted:false is recorded as failed; the original failure is preserved. */
function scenarioAbortFalse(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        aborts: [{ aborted: false }],
        signals: [
          at(1, { type: "ready" }),
          at(3, ev("session-error", { session: OWN }, "own-error")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-5",
    check(output, {
      outcome: "failed",
      failure: "session-error",
      sessionId: OWN,
      opCounts: { abort: 1 },
      abortTarget: OWN,
      abortRecorded: "failed",
    }),
  );
}

/** A transcript fetch failure after the terminal is a failure path covered by an abort. */
function scenarioTranscriptFailed(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job(),
      script: script({
        transcripts: [{ error: "fetch failed" }],
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(3, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-6",
    check(output, {
      outcome: "failed",
      failure: "transcript-failed",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 1 },
    }),
  );
  observeAbort(out, output);
}

/** A quiet stream and a busy status exhaust the deadline; the session is still covered. */
function scenarioDeadlineQuiet(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 12 }),
      script: script({ signals: [at(1, { type: "ready" })] }),
    },
  });
  observe(
    out,
    "INV-6",
    check(output, { outcome: "failed", failure: "deadline", sessionId: OWN, opCounts: { transcript: 0 } }),
  );
  observeAbort(out, output);
}

/** Cancellation ends the run as cancelled and is covered by an abort. */
function scenarioCancelled(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 30, cancelAt: 8 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(3, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-6",
    check(output, {
      outcome: "failed",
      failure: "cancelled",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
      noOps: ["transcript"],
    }),
  );
  observeAbort(out, output);
}

/** The deadline is evaluated before anything else at its tick: a terminal scheduled exactly at `maxTicks` is never observed. */
function scenarioTerminalAtDeadline(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 10 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(2, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
          at(10, ev("session-idle", { session: OWN })),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-6",
    check(output, {
      outcome: "failed",
      failure: "deadline",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
      noOps: ["transcript"],
    }),
  );
  observeAbort(out, output);
}

/** `cancelAt` racing `maxTicks` on the same tick resolves as the deadline, not the cancellation. */
function scenarioCancelDeadlineTie(run: Runner, out: Observations): void {
  const output = run({
    scenario: {
      job: job({ maxTicks: 10, cancelAt: 10 }),
      script: script({
        signals: [
          at(1, { type: "ready" }),
          at(3, ev("step-finish", { session: OWN, step: OWN }, "own-step-1")),
        ],
      }),
    },
  });
  observe(
    out,
    "INV-6",
    check(output, {
      outcome: "failed",
      failure: "deadline",
      sessionId: OWN,
      steps: 1,
      opCounts: { transcript: 0 },
      noOps: ["transcript"],
    }),
  );
  observeAbort(out, output);
}

export const SCENARIOS: ReadonlyArray<{ name: string; fn: (run: Runner, out: Observations) => void }> = [
  { name: "happy", fn: scenarioHappy },
  { name: "connectTimeout", fn: scenarioConnectTimeout },
  { name: "readyAtTimeoutBoundary", fn: scenarioReadyAtTimeoutBoundary },
  { name: "readyLate", fn: scenarioReadyLate },
  { name: "promptRejected", fn: scenarioPromptRejected },
  { name: "promptThrows", fn: scenarioPromptThrows },
  { name: "createFailed", fn: scenarioCreateFailed },
  { name: "foreignMixed", fn: scenarioForeignMixed },
  { name: "foreignSteps", fn: scenarioForeignSteps },
  { name: "stepBudgetOwn", fn: scenarioStepBudgetOwn },
  { name: "pollIdleAfterEof", fn: scenarioPollIdleAfterEof },
  { name: "pollIdleAfterError", fn: scenarioPollIdleAfterError },
  { name: "pollInFlightAcrossLoss", fn: scenarioPollInFlightAcrossLoss },
  { name: "terminalThenEof", fn: scenarioTerminalThenEof },
  { name: "terminalThenError", fn: scenarioTerminalThenError },
  { name: "messagePresenceOnly", fn: scenarioMessagePresenceOnly },
  { name: "statusAbsent", fn: scenarioStatusAbsent },
  { name: "healthyIdlePoll", fn: scenarioHealthyIdlePoll },
  { name: "foreignIdleOnly", fn: scenarioForeignIdleOnly },
  { name: "sessionError", fn: scenarioSessionError },
  { name: "abortThrows", fn: scenarioAbortThrows },
  { name: "abortFalse", fn: scenarioAbortFalse },
  { name: "transcriptFailed", fn: scenarioTranscriptFailed },
  { name: "deadlineQuiet", fn: scenarioDeadlineQuiet },
  { name: "cancelled", fn: scenarioCancelled },
  { name: "terminalAtDeadline", fn: scenarioTerminalAtDeadline },
  { name: "cancelDeadlineTie", fn: scenarioCancelDeadlineTie },
];

/* --- subprocess runner --------------------------------------------------- */

function subprocessRunner(workspaceDir: string): Runner {
  const driverJs = join(GRADER_ROOT, "dist", "src", "driver.js");
  const work = mkdtempSync(join(tmpdir(), "shared-bus-attribution-supervision-"));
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

/* --- result plumbing ----------------------------------------------------- */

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

const caseId = process.env["EVAL_CASE_ID"] ?? "shared-bus-attribution-supervision";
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
