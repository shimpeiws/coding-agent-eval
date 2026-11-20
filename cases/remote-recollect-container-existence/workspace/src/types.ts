export type RunState = "quarantined" | "recollecting" | "blocked" | "discarded";

export interface RemoteRun {
  runId: string;
  state: RunState;
  /** Remote container that held this run's evidence. */
  containerId: string;
  /** Remaining collect attempts the sweep may spend on this run. */
  collectBudget: number;
  /** Set when the run was promoted for recollection. */
  promotedAt: string | null;
}

export type ProbeAnswer = "present" | "missing" | "unknown";

export type RecollectOutcome = "recollected" | "already_recovered" | "refused";

export type RefusalReason =
  | "unknown_run"
  | "not_quarantined"
  | "missing_container"
  | "vanished"
  | "probe_inconclusive";

export interface RecollectResult {
  runId: string;
  outcome: RecollectOutcome;
  /** Present only on refused outcomes. */
  reason: RefusalReason | null;
  /** Probe calls spent by this recollect decision. */
  probeCount: number;
  /** Operator guidance hint on container-loss refusals; never an automatic discard. */
  guidance: "discard_suggested" | null;
}
