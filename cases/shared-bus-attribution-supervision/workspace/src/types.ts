/**
 * The shared-bus supervision domain types. One server carries events for
 * many sessions at once; this model supervises a single job's session on
 * that shared bus.
 */

/**
 * A position at which a bus event can carry a session reference. Events
 * may reference the session itself, the session a message belongs to, or
 * the session a step belongs to.
 */
export type SessionRefPosition = "session" | "message" | "step";

/**
 * The session references one bus event carries, keyed by the position
 * each appears at. A position counts as defined when its key is present
 * on the object, even if the value it holds is empty.
 */
export interface SessionRefs {
  session?: string;
  message?: string;
  step?: string;
}

/**
 * The bus-level event allowlist: the event kinds that can be attributed
 * to a session at all. Every other kind — including `"diagnostic"` —
 * is never session-scoped, whatever references it carries.
 */
export const SESSION_EVENT_KINDS = [
  "step-start",
  "step-finish",
  "message",
  "session-idle",
  "session-error",
] as const;

export type SessionEventKind = (typeof SESSION_EVENT_KINDS)[number];

/** One event on the shared bus. */
export interface BusEvent {
  /** The event kind; see {@link SESSION_EVENT_KINDS}. */
  kind: string;
  /** The session references the event carries. */
  refs: SessionRefs;
  /** The event payload. */
  payload?: unknown;
}

/**
 * One signal the shared stream can deliver at a tick.
 *
 * - `ready` confirms this run's subscription: the bus is live for the
 *   run and session events may follow.
 * - `event` delivers one bus event.
 * - `eof` is the stream's ordinary end; `error` is a stream fault. Both
 *   end delivery: nothing further is observed after either.
 * - `quiet` means nothing was delivered at that tick.
 */
export type BusSignal =
  | { type: "ready" }
  | { type: "event"; event: BusEvent }
  | { type: "eof" }
  | { type: "error"; message: string }
  | { type: "quiet" };

/** Per-session run status as the server reports it. */
export type SessionStatus = "busy" | "idle";

/** The status of every session the server knows, keyed by session id. */
export type SessionStatusMap = Readonly<Record<string, SessionStatus>>;

/** What session creation is asked to do. */
export interface SessionRequest {
  jobId: string;
  prompt: string;
}

/** A created session. */
export interface SessionHandle {
  sessionId: string;
}

/** The server's answer to a prompt dispatch. */
export interface PromptAck {
  accepted: boolean;
}

/** The server's answer to an abort request. */
export interface AbortAck {
  aborted: boolean;
}

export type TranscriptRole = "user" | "assistant" | "tool";

export interface TranscriptEntry {
  role: TranscriptRole;
  text: string;
}

/** The finished session's transcript. */
export interface Transcript {
  sessionId: string;
  entries: TranscriptEntry[];
}

/** The job to supervise. */
export interface Job {
  id: string;
  prompt: string;
  limits: Limits;
}

/**
 * Public run bounds. All durations are logical scheduler ticks.
 *
 * - `stepBudget`: the run stops as `step-budget` on the attributed
 *   `step-finish` event that makes the observed count reach this value.
 * - `connectTimeoutTicks`: ticks the subscription may take to deliver
 *   `ready`, counted from the `stream.subscribe()` call.
 * - `maxTicks`: total ticks the run may consume, counted from
 *   `scheduler.now()` at run start.
 * - `cancelAt`: when set, the tick at which the run is cancelled.
 */
export interface Limits {
  stepBudget: number;
  connectTimeoutTicks: number;
  maxTicks: number;
  cancelAt?: number;
}

export type RunOutcome = "completed" | "failed";

/**
 * The failure classes a finished run reports.
 *
 * - `create-failed` — session creation failed; no abort is attempted on
 *   a session that does not exist.
 * - `connect-timeout` — `ready` was not delivered within
 *   `connectTimeoutTicks` of `subscribe()`.
 * - `prompt-failed` — prompt dispatch threw or was rejected.
 * - `session-error` — an attributed `session-error` event arrived.
 * - `stream-lost` — an unexpected `eof` or `error` arrived before this
 *   session's terminal.
 * - `step-budget` — the attributed step-finish count reached
 *   `limits.stepBudget`.
 * - `deadline` — `scheduler.now()` reached `limits.maxTicks` with no
 *   earlier outcome.
 * - `cancelled` — `scheduler.now()` reached `limits.cancelAt`.
 * - `transcript-failed` — the transcript fetch after a completion
 *   signal threw.
 */
export type FailureKind =
  | "create-failed"
  | "connect-timeout"
  | "prompt-failed"
  | "session-error"
  | "stream-lost"
  | "step-budget"
  | "deadline"
  | "cancelled"
  | "transcript-failed";

/** The run's final report. */
export interface RunReport {
  outcome: RunOutcome;
  /** The failure class; absent when the run completed. */
  failure?: FailureKind;
  /** The session this run supervised, when creation succeeded. */
  sessionId?: string;
  /** Attributed `step-finish` events observed for the session. */
  steps: number;
  /** Logical ticks consumed, per the scheduler. */
  ticks: number;
  /** A short, human-readable explanation of the outcome. */
  reason: string;
}

/**
 * One entry in the run's evidence trail.
 *
 * - `kind: "event"` records an attributed bus event: `session` is the
 *   supervised session, `name` is the event kind, `payload` carries the
 *   event's payload.
 * - `kind: "operation"` records a session operation the run performed;
 *   `name` is the operation name (`"abort"`, `"transcript"`).
 * - `kind: "diagnostic"` records an unattributed diagnostic; it never
 *   carries a payload.
 */
export interface EvidenceEntry {
  kind: "event" | "operation" | "diagnostic";
  /** The session the entry is attributed to, when session-scoped. */
  session?: string;
  /** The event kind or operation name. */
  name: string;
  /** The payload, when the entry carries one. */
  payload?: unknown;
}
