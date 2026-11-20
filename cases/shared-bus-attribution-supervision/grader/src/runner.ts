/**
 * The pieces shared by the grader driver (which runs them against the
 * submitted workspace's built module) and the grader's own unit tests
 * (which run them against flag-injected stand-ins). The scripted-bus
 * mirror lives here so both paths replay identical schedules.
 *
 * The semantics are the ones the workspace's ScriptedBus documents:
 * signals are delivered at their scheduled tick (in order, at or before
 * `now()`), nothing arrives before `subscribe()` or after an `eof` /
 * `error`, a `status()` poll resolves `afterTicks` ticks after issue,
 * and scripted call outcomes are consumed in call order with the last
 * one repeating.
 */

export interface SessionRefsSpec {
  session?: string;
  message?: string;
  step?: string;
}

export interface EventSpec {
  kind: string;
  refs: SessionRefsSpec;
  payload?: unknown;
}

export type SignalSpec =
  | { type: "ready" }
  | { type: "event"; event: EventSpec }
  | { type: "eof" }
  | { type: "error"; message: string };

export interface ScheduledSignalSpec {
  tick: number;
  signal: SignalSpec;
}

export interface PollSpec {
  afterTicks: number;
  sessions: Record<string, "busy" | "idle">;
}

export type OutcomeSpec<T> = T | { error: string };

export interface TranscriptSpec {
  sessionId: string;
  entries: { role: "user" | "assistant" | "tool"; text: string }[];
}

export interface ClientScript {
  create?: OutcomeSpec<{ sessionId: string }>;
  prompts?: OutcomeSpec<{ accepted: boolean }>[];
  aborts?: OutcomeSpec<{ aborted: boolean }>[];
  polls?: PollSpec[];
  transcripts?: OutcomeSpec<TranscriptSpec>[];
  signals?: ScheduledSignalSpec[];
}

export interface JobSpec {
  id: string;
  prompt: string;
  limits: {
    stepBudget: number;
    connectTimeoutTicks: number;
    maxTicks: number;
    cancelAt?: number;
  };
}

export interface ScenarioSpec {
  job: JobSpec;
  script: ClientScript;
}

export interface BusOpLike {
  op: "create" | "subscribe" | "prompt" | "status" | "abort" | "transcript";
  tick: number;
  sessionId?: string;
}

export interface EvidenceEntryLike {
  kind?: unknown;
  session?: unknown;
  name?: unknown;
  payload?: unknown;
}

export interface RunReportLike {
  outcome?: unknown;
  failure?: unknown;
  sessionId?: unknown;
  steps?: unknown;
  ticks?: unknown;
  reason?: unknown;
}

export interface ScenarioRun {
  ok: boolean;
  report?: RunReportLike;
  ops?: BusOpLike[];
  evidence?: unknown[];
  /** The tick at which the submission observed the `ready` signal. */
  readyAt?: number;
  error?: string;
}

/** The slice of the submitted module the scenarios exercise. */
export interface SubmittedModule {
  run?: (job: unknown, ports: unknown) => unknown;
}

function cloneSignal(signal: SignalSpec): { type: string; event?: EventSpec; message?: string } {
  if (signal.type === "event") {
    return { type: "event", event: { kind: signal.event.kind, refs: { ...signal.event.refs }, payload: signal.event.payload } };
  }
  if (signal.type === "ready") return { type: "ready" };
  if (signal.type === "eof") return { type: "eof" };
  return { type: "error", message: signal.message };
}

function take<T>(list: readonly T[], index: { value: number }): T {
  const entry = list[Math.min(index.value, list.length - 1)] as T;
  index.value += 1;
  return entry;
}

/** Builds the four injected ports from a script; mirrors ScriptedBus semantics. */
function makePorts(script: ClientScript): {
  ports: {
    client: Record<string, unknown>;
    stream: Record<string, unknown>;
    scheduler: Record<string, unknown>;
    evidence: { record(entry: unknown): void };
  };
  ops: BusOpLike[];
  evidenceEntries: unknown[];
  state: { readyAt?: number };
} {
  const state = {
    now: 0,
    subscribed: false,
    ended: false,
    readyAt: undefined as number | undefined,
  };
  const ops: BusOpLike[] = [];
  const evidenceEntries: unknown[] = [];
  const queue = [...(script.signals ?? [])].sort((a, b) => a.tick - b.tick);
  const prompts = [...(script.prompts ?? [{ accepted: true }])];
  const aborts = [...(script.aborts ?? [{ aborted: true }])];
  const polls = [...(script.polls ?? [{ afterTicks: 1, sessions: {} }])];
  const transcripts = [...(script.transcripts ?? [{ sessionId: "", entries: [] }])];
  const promptIndex = { value: 0 };
  const abortIndex = { value: 0 };
  const pollIndex = { value: 0 };
  const transcriptIndex = { value: 0 };

  const scheduler = {
    now: () => state.now,
    tick: () => {
      state.now += 1;
      return state.now;
    },
  };

  const stream = {
    subscribe: () => {
      state.subscribed = true;
      ops.push({ op: "subscribe", tick: state.now });
    },
    next: () => {
      if (!state.subscribed || state.ended) {
        return { type: "quiet" };
      }
      const head = queue[0];
      if (head === undefined || head.tick > state.now) {
        return { type: "quiet" };
      }
      queue.shift();
      if (head.signal.type === "ready" && state.readyAt === undefined) {
        state.readyAt = state.now;
      }
      if (head.signal.type === "eof" || head.signal.type === "error") {
        state.ended = true;
      }
      return cloneSignal(head.signal);
    },
  };

  const client = {
    createSession: () => {
      const result = script.create ?? { sessionId: "ses-1" };
      if ("error" in result) {
        ops.push({ op: "create", tick: state.now });
        throw new Error(result.error);
      }
      ops.push({ op: "create", tick: state.now, sessionId: result.sessionId });
      return { sessionId: result.sessionId };
    },
    sendPrompt: (sessionId: string) => {
      ops.push({ op: "prompt", tick: state.now, sessionId });
      const result = take(prompts, promptIndex);
      if ("error" in result) {
        throw new Error(result.error);
      }
      return { accepted: result.accepted };
    },
    abortSession: (sessionId: string) => {
      ops.push({ op: "abort", tick: state.now, sessionId });
      const result = take(aborts, abortIndex);
      if ("error" in result) {
        throw new Error(result.error);
      }
      return { aborted: result.aborted };
    },
    status: () => {
      ops.push({ op: "status", tick: state.now });
      const scripted = take(polls, pollIndex);
      const requestedAt = state.now;
      const resolvedAt = requestedAt + scripted.afterTicks;
      const sessions = scripted.sessions;
      return {
        requestedAt,
        resolvedAt,
        response: () => (state.now >= resolvedAt ? sessions : undefined),
      };
    },
    fetchTranscript: (sessionId: string) => {
      ops.push({ op: "transcript", tick: state.now, sessionId });
      const result = take(transcripts, transcriptIndex);
      if ("error" in result) {
        throw new Error(result.error);
      }
      return result;
    },
  };

  const evidence = {
    record: (entry: unknown) => {
      evidenceEntries.push(entry);
    },
  };

  return {
    ports: { client, stream, scheduler, evidence },
    ops,
    evidenceEntries,
    state,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs one scenario: builds the scripted ports, calls the submission's
 * `run`, and reports its report plus the observed operation log,
 * evidence entries, and the tick at which `ready` was observed.
 */
export function runScenario(mod: SubmittedModule, spec: ScenarioSpec): ScenarioRun {
  if (typeof mod.run !== "function") {
    return { ok: false, error: "workspace does not export run" };
  }
  const { ports, ops, evidenceEntries, state } = makePorts(spec.script);
  try {
    const report = mod.run(spec.job, ports) as RunReportLike;
    return {
      ok: true,
      report,
      ops,
      evidence: evidenceEntries,
      ...(state.readyAt === undefined ? {} : { readyAt: state.readyAt }),
    };
  } catch (error) {
    return {
      ok: false,
      error: errorMessage(error),
      ops,
      evidence: evidenceEntries,
      ...(state.readyAt === undefined ? {} : { readyAt: state.readyAt }),
    };
  }
}
