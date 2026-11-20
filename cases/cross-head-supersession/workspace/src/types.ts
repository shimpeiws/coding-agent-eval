export type HeadSha = string;
export type FindingId = string;

export interface ReviewFinding {
  id: FindingId;
  detail: string;
}

/** A `complete` review established authoritative state; a `degraded` one did not. */
export type ReviewQuality = "complete" | "degraded";

export interface CommittedReview {
  head: HeadSha;
  quality: ReviewQuality;
  findings: readonly ReviewFinding[];
}

/** Delayed publication work created while a review was in flight. */
export interface PendingJob {
  head: HeadSha;
  finding: FindingId;
  payload: string;
}

export type DrainDisposition = "published" | "superseded";

export interface DrainEntry {
  job: PendingJob;
  disposition: DrainDisposition;
}

export interface PublicationSink {
  publish(head: HeadSha, finding: FindingId, payload: string): void;
}

export interface ReviewBoard {
  /** Record a finished review pass. Commit order defines recency. */
  commit(review: CommittedReview): void;
  /** Schedule a delayed side effect for a finding observed on a head. */
  enqueue(job: PendingJob): void;
  /**
   * Drain pending jobs against the current authoritative review. Returns the
   * journal for this drain only; jobs are consumed whether published or
   * superseded.
   */
  drain(sink: PublicationSink): readonly DrainEntry[];
}
