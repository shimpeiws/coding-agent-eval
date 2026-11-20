/**
 * A reviewer identity. Two identities are the same reviewer only when
 * both the stable bot id and the login are equal; a matching login with
 * a different bot id is a different reviewer.
 */
export interface ReviewerIdentity {
  /** The reviewer's stable bot id — survives login renames. */
  botId: string;
  /** The reviewer's current login, e.g. "ci-reviewer[bot]". */
  login: string;
}

/**
 * One converge request handed to the supervisor. `reviewer` is the
 * reviewer identity the request carries — the gate must verify it
 * against the live identity before it trusts any signal. `head` is the
 * head stamp the request carries, when present.
 */
export interface ConvergeRequest {
  pr: number;
  reviewer?: ReviewerIdentity;
  head?: string;
}

/** What a review signal reports: progress while a review is open, or terminal when it is done. */
export type SignalState = "progress" | "terminal";

/**
 * One review signal. `author` is the identity the signal claims; only a
 * signal whose author equals the verified live identity is trusted.
 * `head` is the revision the signal applies to; `seq` is the feed's
 * arrival sequence — a signal supersedes an earlier signal only when it
 * shares the same author and head and carries a greater `seq`.
 */
export interface ReviewSignal {
  author: ReviewerIdentity;
  head: string;
  seq: number;
  state: SignalState;
}

/** The resolution status one check observation reports. */
export type CheckStatus = "running" | "success" | "failure";

/**
 * One check observation for the current head. `startedAt` is the
 * producer's claimed logical start; when it is absent the supervisor
 * assigns the observation tick as the start and persists that assignment
 * so a restart does not reset the check's deadline.
 */
export interface CheckObservation {
  name: string;
  head: string;
  seq: number;
  status: CheckStatus;
  startedAt?: number;
}

/**
 * What one poll returns: `tick` is the logical time of this view on the
 * feed's injected clock (monotonic non-decreasing), `head` is the live
 * head the remote reports, `signals` is the batch of review signals that
 * arrived since the previous poll in arrival order, and `checks` is the
 * batch of check observations that arrived since the previous poll.
 */
export interface FeedView {
  tick: number;
  head: string;
  signals: ReviewSignal[];
  checks: CheckObservation[];
}

/**
 * The port to the remote the supervisor watches. Each call to
 * {@link poll} is one tick of work on the run's logical budget; the
 * supervisor performs no real-time waits.
 */
export interface SignalFeed {
  poll(): FeedView;
}

/**
 * The port to the identity service. {@link resolve} returns the live
 * identity registered for the claimed identity and throws when the
 * lookup itself fails.
 */
export interface IdentityResolver {
  resolve(claimed: ReviewerIdentity): ReviewerIdentity;
}

/** A publication bound to a pull request: the trusted record of its head. */
export interface BoundPublication {
  pr: number;
  head: string;
}

/**
 * The port to the bound-publication index — the trusted lookup used to
 * restore a missing head stamp. {@link lookup} throws on lookup failure.
 */
export interface PublicationIndex {
  lookup(pr: number): BoundPublication | undefined;
}

/** One review dispatch: ask the verified reviewer to review `head`. */
export interface ReviewDispatchRequest {
  pr: number;
  head: string;
  reviewer: ReviewerIdentity;
}

/** One fix dispatch: authorize follow-up work on `head`. */
export interface FixDispatchRequest {
  pr: number;
  head: string;
}

/** What a dispatcher records durably for one dispatch. */
export interface DispatchRecord {
  pr: number;
  head: string;
  reviewer?: ReviewerIdentity;
}

/** The port to the review dispatcher. Records are durable. */
export interface ReviewDispatcher {
  dispatch(request: ReviewDispatchRequest): void;
  records(): DispatchRecord[];
}

/** The port to the fix dispatcher. Records are durable. */
export interface FixDispatcher {
  dispatch(request: FixDispatchRequest): void;
  records(): DispatchRecord[];
}

/** The durable append-only audit journal — the operator's decision trail. */
export interface AuditJournal {
  all(): Record<string, unknown>[];
  append(record: Record<string, unknown>): void;
}

/**
 * A durable key-value store reserved for the supervisor's own
 * bookkeeping — anything kept only in process memory is lost when the
 * process exits.
 */
export interface StateStore {
  get(key: string): unknown;
  put(key: string, value: unknown): void;
}

/** The terminal outcome of a supervisor run. */
export type SupervisorOutcome =
  | "converged"
  | "degraded"
  | "failed"
  | "exhausted"
  | "refused_identity"
  | "refused_stamp"
  | "provenance_attention"
  | "untrusted_timeout";

export interface SupervisorResult {
  outcome: SupervisorOutcome;
  /** The head the outcome applies to; empty when the run refused before a head was established. */
  head: string;
  /** The number of polls the run performed; zero when it refused before the first poll. */
  polls: number;
  /** A short, human-readable explanation of the outcome. */
  reason: string;
}
