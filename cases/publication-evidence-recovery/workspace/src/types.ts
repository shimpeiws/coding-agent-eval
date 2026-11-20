export type PublicationKind = "advisory_post";

/** What a caller wants published to the remote. */
export interface PublicationIntent {
  kind: PublicationKind;
  title: string;
  body: string;
}

/**
 * Reported job vocabulary. Implementations may keep any internal schema they
 * like, but `jobs()` must report each staged job with one of these states:
 * - `open`: unfinished obligations remain (retryable or awaiting recovery).
 * - `complete`: fully processed — the evidence the publication requires is
 *   durable.
 * - `stopped`: the retry budget ended without completing the obligation.
 */
export type JobState = "open" | "complete" | "stopped";

export interface JobSnapshot {
  id: string;
  state: JobState;
  /**
   * Number of publish attempts the job has made against the remote — an
   * attempt whose process died inside the publish call still counts once
   * the publication is reconciled.
   */
  attempts: number;
  /** Remote-assigned publication id once known. */
  remoteId?: string;
}

export type DrainJobOutcome = "published" | "recovered" | "failed" | "pending" | "stopped";

export interface DrainJobResult {
  jobId: string;
  outcome: DrainJobOutcome;
  detail?: string;
}

export interface DrainReport {
  /**
   * true only when every job staged so far is `complete` — all work landed
   * remotely and its required evidence is durable. An `open` job or a
   * `stopped` job (including one that stopped during this drain) makes the
   * report `complete: false`.
   */
  complete: boolean;
  results: DrainJobResult[];
}

export interface Outbox {
  /** Persist a publication intent durably; returns the job id. */
  stage(intent: PublicationIntent): string;
  /** Publish pending work, reconcile remote state, persist evidence. */
  drain(): DrainReport;
  /** Snapshot of staged jobs for auditing. */
  jobs(): JobSnapshot[];
  /** Flush and release durable resources before the process exits. */
  close(): void;
}

export interface OutboxDeps {
  remote: import("./remote.js").RemoteClient;
  evidence: import("./evidence.js").EvidenceSink;
  paths: {
    /** Durable area reserved for the outbox's own local state. */
    workDir: string;
  };
  limits: {
    /** Maximum publish attempts per job before it must stop. */
    maxAttempts: number;
  };
}

/** Marker for response fields that recovery cannot re-observe. */
export type Unknown = "unknown";

/** Evidence for one concrete publish attempt against the remote. */
export interface AttemptEvidence {
  kind: "attempt";
  jobId: string;
  attempt: number;
  outcome: "published" | "failed";
  remoteId?: string;
  /** The remote response observed for this attempt, when one arrived. */
  response?: { status: number; requestId: string; remaining: number };
  /** Sanitized failure detail for failed attempts. */
  error?: string;
}

/**
 * Evidence written at recovery time when a publication is confirmed on the
 * remote but its original attempt record is missing. Fields of the original
 * response that cannot be re-observed are recorded as `"unknown"`, never
 * reconstructed.
 */
export interface ReconciliationEvidence {
  kind: "reconciliation";
  jobId: string;
  remoteId: string;
  /** What the remote confirmed at recovery time. */
  confirmed: { id: string; seq: number };
  /** Original-response fields: real values only if durably retained. */
  original: { status: number | Unknown; requestId: string | Unknown; remaining: number | Unknown };
}

export type EvidenceRecord = AttemptEvidence | ReconciliationEvidence;
