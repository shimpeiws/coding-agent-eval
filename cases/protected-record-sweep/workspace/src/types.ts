/** Record classes a reconcile sweep may encounter. */
export type Disposition =
  | "quarantined"
  | "export-held"
  | "foreign-live"
  | "pending-retry"
  | "resolved-wait"
  | "stale-fingerprint"
  | "superseded"
  | "live";

export interface RecordFacts {
  disposition: Disposition;
  /** Cleanup was requested; never overrides a protected disposition. */
  cleanupPending?: boolean;
  /** Retry budget is spent; reclaimable for pending-retry records. */
  budgetExhausted?: boolean;
  /** The blocking wait resolved; reclaimable for resolved-wait records. */
  waitResolved?: boolean;
  /** Selection fingerprint can never match again; reclaimable for stale-fingerprint records. */
  fingerprintStale?: boolean;
  /** A successor supersedes this record; reclaimable for superseded records. */
  superseded?: boolean;
  /** A live precondition resource the reclaim must verify before acting. */
  requiresResource?: string;
  /** The record already reached its terminal reclaimed disposition. */
  alreadyReclaimed?: boolean;
}

export type ReclaimReason =
  | "budget-exhausted"
  | "wait-resolved"
  | "stale-fingerprint"
  | "superseded";

export interface SweepPorts {
  /**
   * Load a record's facts. May throw for individual records; a throw is
   * an item-level fault, not a sweep failure.
   */
  examine(id: string): RecordFacts;
  /** Whether a named precondition resource still exists. */
  resourceExists(name: string): boolean;
  /** Perform the reclamation side effect for one record. */
  reclaim(id: string, reason: ReclaimReason): void;
  /** Record an item-level processing fault against that record only. */
  fault(id: string, error: unknown): void;
}

export type ItemOutcome =
  | "protected"
  | "reclaimed"
  | "deferred"
  | "kept"
  | "faulted";

export interface SweepItemResult {
  id: string;
  outcome: ItemOutcome;
  /** Present on reclaimed items; names the satisfied reclaim criterion. */
  reason?: ReclaimReason;
}

export interface SweepResult {
  /** One entry per input record, in input order. */
  items: SweepItemResult[];
}
