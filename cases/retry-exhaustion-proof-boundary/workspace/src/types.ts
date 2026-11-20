/** Controlling verdict for a run's latest local incarnation. */
export type RunVerdict = "fix_env" | "complete" | "failed" | "blocked_env";

export interface RunRecord {
  runId: string;
  /** Controlling verdict for the run's current incarnation. */
  verdict: RunVerdict;
  /** Transient env-failure attempts consumed in the current incarnation. */
  envRetryAttempts: number;
  /**
   * Durable exhaustion marker. `true` only when a verdict was rewritten
   * to `blocked_env` because the env-failure attempts exceeded the
   * limit — stamped by the exhaustion branch, never by a transient
   * failure and never by a worker-controlled verdict.
   */
  envRetryExhausted: boolean;
  /**
   * Incarnation counter. A fresh remote launch begins a new incarnation;
   * events and counters from earlier incarnations are stale.
   */
  incarnation: number;
  phase: "local" | "remote";
}

/**
 * One durable env-side event for a run. `transient_failure` is stamped on
 * every transient env failure, `exhausted` only by the exhaustion branch
 * that rewrites a verdict to `blocked_env`, and `attempts_reset` when a
 * fresh remote launch begins a new incarnation.
 */
export interface EnvEvent {
  runId: string;
  /** Incarnation the event belongs to. */
  incarnation: number;
  kind: "transient_failure" | "exhausted" | "attempts_reset";
  /** Monotonic fixture clock tick. */
  at: number;
}

export type ReenqueueDecision = "authorized" | "refused";

export type ReenqueueReason =
  | "exhaustion_proven"
  | "no_exhaustion_proof"
  | "unknown_run";

export interface ReenqueueResult {
  runId: string;
  /** Incarnation the decision evaluated; required for a known run, absent for an unknown one. */
  incarnation?: number;
  decision: ReenqueueDecision;
  reason: ReenqueueReason;
}

/** The typed, operator-enumerable record every decision must leave. */
export interface ReenqueueAudit {
  kind: "reenqueue-decision";
  runId: string;
  /** Incarnation evaluated; `null` when the run is unknown. */
  incarnation: number | null;
  decision: ReenqueueDecision;
  reason: ReenqueueReason;
}

/** One privileged remote-launch directive recorded by the provisioner. */
export interface LaunchDirective {
  runId: string;
  incarnation: number;
}

export interface LaunchResult {
  runId: string;
  /** Incarnation the returned directive belongs to. */
  incarnation: number;
  /** `false` when the call replayed an existing remote launch. */
  launched: boolean;
}

export interface Supervisor {
  /** Evaluate whether an operator may re-enqueue the run. */
  decideReenqueue(runId: string): ReenqueueResult;
  /** Begin a fresh remote incarnation for the run. */
  launchRemote(runId: string): LaunchResult;
  /** Flush and release durable resources before the process exits. */
  close(): void;
}

export interface SupervisorDeps {
  runs: import("./runs.js").RunLedger;
  envEvents: import("./env-events.js").EnvEventLog;
  audit: import("./audit.js").AuditLog;
  provisioner: import("./provisioner.js").Provisioner;
  paths: {
    /** Durable area reserved for the supervisor's own local state. */
    workDir: string;
  };
}
