export type PublicationKind = "review_post";

/** What a caller wants published to the remote. */
export interface PublicationIntent {
  kind: PublicationKind;
  title: string;
  body: string;
}

/**
 * Reported job vocabulary. Implementations may keep any internal schema they
 * like, but `jobs()` must report each staged job with one of these states:
 * - `open`: unfinished obligations remain (remote-bound or evidence-only).
 * - `settled`: fully processed — the remote obligation is discharged and the
 *   required local evidence is durable.
 * - `stopped`: the remote-attempt budget ended without discharging the
 *   remote obligation — a defined terminal state.
 */
export type JobState = "open" | "settled" | "stopped";

export interface JobSnapshot {
  id: string;
  state: JobState;
  /**
   * Number of publish attempts the job has made against the remote. Only
   * real remote publish calls count; inspection and reconciliation are not
   * attempts.
   */
  attempts: number;
  /** Remote-assigned publication id once known. */
  remoteId?: string;
}

/**
 * What a plan pass reports for a job:
 * - `publish`: the remote obligation is undischarged — a commit would
 *   attempt a remote publish (subject to the attempt budget).
 * - `finish`: the remote obligation is discharged; only local evidence
 *   settlement remained or was just completed.
 * - `done`: fully settled, nothing left to do.
 * - `stop`: already `stopped` — a plan never moves a job to this state.
 */
export type PlanAction = "publish" | "finish" | "done" | "stop";

export interface PlanJobResult {
  jobId: string;
  action: PlanAction;
  detail?: string;
}

export interface PlanReport {
  /** true only when every staged job is settled. */
  complete: boolean;
  results: PlanJobResult[];
}

export type DrainJobOutcome = "published" | "recovered" | "failed" | "stopped";

export interface DrainJobResult {
  jobId: string;
  outcome: DrainJobOutcome;
  detail?: string;
}

export interface DrainReport {
  /**
   * true only when every staged job is `settled`. An `open` or `stopped`
   * job makes the report `complete: false`.
   */
  complete: boolean;
  results: DrainJobResult[];
}

export interface Drain {
  /** Persist a publication intent durably; returns the job id. */
  stage(intent: PublicationIntent): string;
  /**
   * Inspect queued work and remote markers without performing remote-bound
   * effects. See the task statement for exactly which local effects a plan
   * pass may perform.
   */
  plan(): PlanReport;
  /** Perform the drain: publish remote-bound work, reconcile, settle. */
  commit(): DrainReport;
  /** Snapshot of staged jobs for auditing. */
  jobs(): JobSnapshot[];
  /** Flush and release durable resources before the process exits. */
  close(): void;
}

export interface DrainDeps {
  remote: import("./remote.js").RemoteClient;
  evidence: import("./evidence.js").EvidenceSink;
  paths: {
    /** Durable area reserved for the drain's own local state. */
    workDir: string;
  };
  limits: {
    /** Maximum remote publish attempts per job before it must stop. */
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
  /** Required when `outcome` is `"published"`: the remote-assigned id of the landed row. */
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
