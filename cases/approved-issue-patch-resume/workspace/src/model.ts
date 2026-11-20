/**
 * One recorded mutation of a tracker issue. Every write — including a
 * write that changes nothing — appends an event so a restarted run
 * can tell its own earlier effects apart from third-party ones.
 */
export interface TrackerEvent {
  /** Monotonic sequence number; every mutation increments it. */
  readonly revision: number;
  /** Who performed the mutation (the agent's id or any other actor). */
  readonly actor: string;
  readonly kind: "set-body" | "remove-label" | "add-label" | "comment" | "close" | "reopen";
  readonly detail?: string;
}

/** The observable state of one tracker issue. */
export interface IssueState {
  readonly number: number;
  readonly body: string;
  readonly labels: readonly string[];
  readonly comments: readonly { author: string; body: string }[];
  readonly closed: boolean;
  /**
   * Mutation history in revision order.
   */
  readonly history: readonly TrackerEvent[];
  /**
   * `false` means the tracker cannot enumerate events after the last
   * recorded revision — outcomes in that unrecorded window are
   * unknown.
   */
  readonly historyComplete: boolean;
}

/** One approved patch step. */
export type PatchStep =
  | { readonly op: "set-body"; readonly body: string }
  | { readonly op: "remove-label"; readonly label: string };

/**
 * An approved patch plan. `baseRevision` binds the approval to the
 * issue state it was approved against; `agentId` identifies which
 * events count as the plan's own prior effects.
 */
export interface PatchPlan {
  readonly issueNumber: number;
  readonly agentId: string;
  readonly baseRevision: number;
  readonly steps: readonly PatchStep[];
}

/**
 * The per-step outcome recorded in a report.
 *
 * - `done`: this run performed the write.
 * - `already-done`: the post-base history proves the plan's own prior
 *   run already completed the step — or the desired state was present
 *   at approval and never touched since; no write was issued.
 * - `unattempted`: the step was not reached (stale skip, unknown
 *   outcome, or an earlier step ended the attempt).
 */
export type StepStatus = "done" | "already-done" | "unattempted";

export interface StepOutcome {
  readonly step: PatchStep;
  readonly status: StepStatus;
}

/**
 * The attempt's overall status.
 *
 * - `applied`: every step completed this run or was proven already
 *   done by this plan's own prior effects.
 * - `stale`: post-base history contains a third-party change — the
 *   approval is stale and nothing was written. A body that already
 *   matches the plan does not override staleness.
 * - `unknown`: the tracker cannot enumerate post-base events, or the
 *   plan's own recorded effects cannot be reconciled with the plan.
 *   Proven completed steps keep their results; the uncertain step and
 *   everything after it are `unattempted`. Nothing further is written.
 * - `preview`: a dry run; reports what apply would do and performs no
 *   writes.
 */
export type PatchStatus = "applied" | "stale" | "unknown" | "preview";

export interface PatchReport {
  readonly status: PatchStatus;
  readonly steps: readonly StepOutcome[];
}

/** `apply` performs the plan; `preview` reports without writing. */
export type ApplyMode = "apply" | "preview";
