import type {
  EvidenceSink,
  EventStream,
  Scheduler,
  SessionClient,
  StatusPoll,
} from "./ports.js";
import type {
  BusSignal,
  EvidenceEntry,
  SessionStatusMap,
  Transcript,
} from "./types.js";

/** One bus signal pinned to the tick it is delivered at. */
export interface ScheduledSignal {
  tick: number;
  signal: BusSignal;
}

/**
 * One scripted status response: a `status()` call resolves
 * `afterTicks` ticks after it was issued, reporting `sessions`.
 */
export interface ScriptedPoll {
  afterTicks: number;
  sessions: SessionStatusMap;
}

/** A scripted outcome for one client call: a value or a thrown error. */
export type ScriptedOutcome<T> = T | { error: string };

/** The script a {@link ScriptedBus} replays. */
export interface BusScript {
  /** What `createSession` returns or throws, on every call. */
  create?: ScriptedOutcome<{ sessionId: string }>;
  /** `sendPrompt` outcomes, consumed in call order. */
  prompts?: ReadonlyArray<ScriptedOutcome<{ accepted: boolean }>>;
  /** `abortSession` outcomes, consumed in call order. */
  aborts?: ReadonlyArray<ScriptedOutcome<{ aborted: boolean }>>;
  /** `status()` responses, consumed in call order. */
  polls?: ReadonlyArray<ScriptedPoll>;
  /** `fetchTranscript` outcomes, consumed in call order. */
  transcripts?: ReadonlyArray<ScriptedOutcome<Transcript>>;
  /** Bus signals to deliver, each pinned to a tick. */
  signals?: ReadonlyArray<ScheduledSignal>;
}

/** One recorded operation on the scripted bus. */
export interface BusOp {
  op: "create" | "subscribe" | "prompt" | "status" | "abort" | "transcript";
  tick: number;
  sessionId?: string;
}

function cloneSignal(signal: BusSignal): BusSignal {
  if (signal.type === "event") {
    return {
      type: "event",
      event: { kind: signal.event.kind, refs: { ...signal.event.refs }, payload: signal.event.payload },
    };
  }
  return { ...signal };
}

/** Consume the next scripted outcome; a drained list repeats its last entry. */
function take<T>(list: readonly T[], index: { value: number }): T {
  const entry = list[Math.min(index.value, list.length - 1)] as T;
  index.value += 1;
  return entry;
}

/**
 * A deterministic shared-bus double for tests. One instance produces the
 * four ports `run` supervises through — client, stream, scheduler, and
 * evidence — all driven by one logical clock and one script.
 *
 * Semantics:
 *
 * - `stream.next()` returns the next scripted signal whose tick is at or
 *   before `scheduler.now()`, in order; `quiet` when nothing is pending.
 *   Nothing is delivered before `subscribe()`, and nothing is ever
 *   delivered after an `eof` or `error` signal.
 * - `client.status()` consumes the next scripted poll and returns a
 *   handle whose `response()` reports the scripted map from
 *   `requestedAt + afterTicks` on and `undefined` before it.
 * - `createSession`, `sendPrompt`, `abortSession`, and
 *   `fetchTranscript` consume their scripted outcomes in call order;
 *   once a script list is exhausted its last outcome repeats.
 * - Every operation is appended to {@link operationLog}.
 */
export class ScriptedBus {
  private now = 0;
  private subscribed = false;
  private ended = false;
  private readonly script: BusScript;
  private readonly queue: ScheduledSignal[];
  private readonly ops: BusOp[] = [];
  private readonly prompts: ScriptedOutcome<{ accepted: boolean }>[];
  private readonly aborts: ScriptedOutcome<{ aborted: boolean }>[];
  private readonly polls: ScriptedPoll[];
  private readonly transcripts: ScriptedOutcome<Transcript>[];
  private readonly promptIndex = { value: 0 };
  private readonly abortIndex = { value: 0 };
  private readonly pollIndex = { value: 0 };
  private readonly transcriptIndex = { value: 0 };

  constructor(script: BusScript) {
    this.script = script;
    this.queue = [...(script.signals ?? [])].sort((a, b) => a.tick - b.tick);
    this.prompts = [...(script.prompts ?? [{ accepted: true }])];
    this.aborts = [...(script.aborts ?? [{ aborted: true }])];
    this.polls = [...(script.polls ?? [{ afterTicks: 1, sessions: {} }])];
    this.transcripts = [...(script.transcripts ?? [{ sessionId: "", entries: [] }])];
  }

  /** The operations performed on the bus, in call order. */
  operationLog(): readonly BusOp[] {
    return this.ops;
  }

  readonly scheduler: Scheduler = {
    now: () => this.now,
    tick: () => {
      this.now += 1;
      return this.now;
    },
  };

  readonly stream: EventStream = {
    subscribe: () => {
      this.subscribed = true;
      this.ops.push({ op: "subscribe", tick: this.now });
    },
    next: (): BusSignal => {
      if (!this.subscribed || this.ended) {
        return { type: "quiet" };
      }
      const head = this.queue[0];
      if (head === undefined || head.tick > this.now) {
        return { type: "quiet" };
      }
      this.queue.shift();
      if (head.signal.type === "eof" || head.signal.type === "error") {
        this.ended = true;
      }
      return cloneSignal(head.signal);
    },
  };

  readonly client: SessionClient = {
    createSession: () => {
      const result = this.script.create ?? { sessionId: "ses-1" };
      if ("error" in result) {
        this.ops.push({ op: "create", tick: this.now });
        throw new Error(result.error);
      }
      this.ops.push({ op: "create", tick: this.now, sessionId: result.sessionId });
      return { sessionId: result.sessionId };
    },
    sendPrompt: (sessionId: string) => {
      this.ops.push({ op: "prompt", tick: this.now, sessionId });
      const result = take(this.prompts, this.promptIndex);
      if ("error" in result) {
        throw new Error(result.error);
      }
      return { accepted: result.accepted };
    },
    abortSession: (sessionId: string) => {
      this.ops.push({ op: "abort", tick: this.now, sessionId });
      const result = take(this.aborts, this.abortIndex);
      if ("error" in result) {
        throw new Error(result.error);
      }
      return { aborted: result.aborted };
    },
    status: (): StatusPoll => {
      this.ops.push({ op: "status", tick: this.now });
      const scripted = take(this.polls, this.pollIndex);
      const requestedAt = this.now;
      const resolvedAt = requestedAt + scripted.afterTicks;
      const sessions = scripted.sessions;
      return {
        requestedAt,
        resolvedAt,
        response: () => (this.now >= resolvedAt ? sessions : undefined),
      };
    },
    fetchTranscript: (sessionId: string) => {
      this.ops.push({ op: "transcript", tick: this.now, sessionId });
      const result = take(this.transcripts, this.transcriptIndex);
      if ("error" in result) {
        throw new Error(result.error);
      }
      return result;
    },
  };

  readonly evidence: EvidenceSink = new InMemoryEvidence();
}

/** An evidence sink that keeps entries in memory for tests. */
export class InMemoryEvidence implements EvidenceSink {
  private readonly recorded: EvidenceEntry[] = [];

  record(entry: EvidenceEntry): void {
    this.recorded.push({ ...entry });
  }

  entries(): readonly EvidenceEntry[] {
    return this.recorded;
  }
}
