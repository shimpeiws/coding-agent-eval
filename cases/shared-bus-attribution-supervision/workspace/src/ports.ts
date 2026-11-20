import type {
  AbortAck,
  BusSignal,
  EvidenceEntry,
  PromptAck,
  SessionHandle,
  SessionRequest,
  SessionStatusMap,
  Transcript,
} from "./types.js";

/**
 * A status poll in flight. The request lands immediately; the server's
 * response is scheduled for `resolvedAt` and is observable through
 * {@link StatusPoll.response} from that tick on.
 */
export interface StatusPoll {
  /** The tick at which `SessionClient.status()` was called. */
  requestedAt: number;
  /** The tick at which the server's response is scheduled to land. */
  resolvedAt: number;
  /**
   * The reported per-session status map once the response has landed
   * (`scheduler.now() >= resolvedAt`), or `undefined` while the poll is
   * still in flight.
   */
  response(): SessionStatusMap | undefined;
}

/** The session server, shared by many sessions at once. */
export interface SessionClient {
  /**
   * Create a session for the job. Throws when creation fails; a failed
   * creation means no session exists to supervise or abort.
   */
  createSession(request: SessionRequest): SessionHandle;
  /**
   * Dispatch the job's prompt to a created session. The response may be
   * a rejection (`accepted: false`); the call itself may also throw. A
   * failed response does not prove the prompt never reached the server.
   */
  sendPrompt(sessionId: string, prompt: string): PromptAck;
  /**
   * Ask the server to abort a session. Never assumed to succeed: the
   * ack may report `aborted: false` and the call may throw.
   */
  abortSession(sessionId: string): AbortAck;
  /**
   * Issue a status poll across the whole server. The response is
   * scheduled for `resolvedAt`; polls can be in flight while stream
   * signals arrive.
   */
  status(): StatusPoll;
  /**
   * Fetch the session's transcript after a completion signal. Throws
   * when the fetch fails.
   */
  fetchTranscript(sessionId: string): Transcript;
}

/** The shared event stream one run subscribes to. */
export interface EventStream {
  /**
   * Subscribe this run to the bus. The `ready` signal confirms the
   * subscription through {@link next}; nothing is delivered before
   * `subscribe()` is called.
   */
  subscribe(): void;
  /**
   * Return the next pending bus signal scheduled at or before the
   * current tick, in schedule order, or `quiet` when nothing is
   * pending. After `eof` or `error`, `next()` returns `quiet` for every
   * later tick.
   */
  next(): BusSignal;
}

/**
 * The run's logical clock. The supervisor advances it explicitly; all
 * waits, timeouts, deadlines, and the cancel point are counted in these
 * ticks. There is no real-time component.
 */
export interface Scheduler {
  /** The current logical tick. */
  now(): number;
  /** End the current tick and start the next; returns the new tick. */
  tick(): number;
}

/** The run's evidence trail. */
export interface EvidenceSink {
  record(entry: EvidenceEntry): void;
}

/** The injected dependencies `run` supervises through. */
export interface SupervisorPorts {
  client: SessionClient;
  stream: EventStream;
  scheduler: Scheduler;
  evidence: EvidenceSink;
}
