export type FailureKind =
  | "transport"
  | "bound"
  | "missing"
  | "deadline"
  | "rejected"
  | "unrecognized";

export interface Failure {
  kind: FailureKind;
  /** Human-readable evidence reported by the failed attempt. */
  detail: string;
}

export type AttemptOutcome =
  | { status: "ok"; value: string }
  | { status: "failed"; failure: Failure };

export interface RetryContext {
  /** 1-based index of the attempt now being made; retries only. */
  attempt: number;
  /** Failure kind observed on the immediately previous attempt. */
  lastFailure: FailureKind;
  /** Present only on a reduced-coverage attempt permitted after a bound refusal. */
  degraded?: true;
}

export interface Operation {
  id: string;
  /** Only "inspect" operations have a declared reduced-coverage mode. */
  mode: "inspect" | "publish";
  payload: string;
}

export interface Executor {
  /**
   * Perform one attempt of the operation. The first attempt carries no
   * context; every later attempt carries the previous failure's kind.
   */
  attempt(operation: Operation, context?: RetryContext): AttemptOutcome;
}

export interface Policy {
  /** Total attempts allowed per operation, degraded attempts included. */
  maxAttempts: number;
  /** Whether the reduced-coverage mode may be used at all. */
  allowDegraded: boolean;
}

export type Disposition =
  | { outcome: "succeeded"; value: string; attempts: number }
  | { outcome: "degraded"; value: string; attempts: number; coverage: "partial"; note: string }
  | { outcome: "exhausted"; attempts: number; lastKind: FailureKind; detail: string }
  | { outcome: "terminal"; attempts: number; reason: FailureKind; detail: string };

export interface OperationResult {
  id: string;
  disposition: Disposition;
}
