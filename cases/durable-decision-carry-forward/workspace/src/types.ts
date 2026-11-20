export interface Finding {
  /** Stable identity used to match decisions across runs and generations. */
  id: string;
  head: string;
  /** "meta" findings carry no actionable content and can never be halted or repaired. */
  kind: "actionable" | "meta";
  detail: string;
}

export type DecisionKind = "fix" | "dismiss" | "accept";

export interface Decision {
  findingId: string;
  kind: DecisionKind;
  /** Episode the human answered in; matching is by findingId, not episode. */
  episode: string;
}

export type NonCompletedStatus = "timed_out" | "failed" | "aborted";

export type RunOutcome =
  | { status: "completed"; patch?: string }
  | { status: NonCompletedStatus };

export interface RetryState {
  /** Repair attempts dispatched so far for this finding's fix decision. */
  attempts: number;
  /** Status of the most recent non-completed attempt. */
  lastOutcome?: NonCompletedStatus;
  /** True once a completed repair discharged the fix decision. */
  discharged: boolean;
}

export interface RepairContext {
  attempts: number;
  lastOutcome?: NonCompletedStatus;
}

export interface RepairExecutor {
  /**
   * Dispatch one bounded repair for the finding. `context` carries the
   * durable retry state of prior non-completed attempts; the first ever
   * dispatch receives none.
   */
  repair(finding: Finding, context?: RepairContext): RunOutcome;
}

export interface DecisionStore {
  /** All recorded decisions for a subject, across every generation. */
  decisions(subject: string): readonly Decision[];
  /** Durable execution state of a finding's fix decision. */
  fixState(subject: string, findingId: string): RetryState | undefined;
  put(subject: string, decision: Decision): void;
  recordAttempt(subject: string, findingId: string, outcome: NonCompletedStatus): void;
  discharge(subject: string, findingId: string): void;
}

export interface WaitRecord {
  episode: string;
  subject: string;
  /** The actionable findings a human can actually answer. */
  findings: readonly Finding[];
}

export interface ConvergePorts {
  /** Currently open findings for the subject. */
  findings(subject: string): readonly Finding[];
  repair: RepairExecutor;
  decisions: DecisionStore;
  /** Record a human-judgment wait. Called at most once per run. */
  wait(record: WaitRecord): void;
}

export type ConvergeEvent =
  | { type: "suppressed"; findingId: string }
  | { type: "dispatched"; findingId: string; context?: RepairContext }
  | { type: "settled"; findingId: string }
  | { type: "armed"; findingId: string; lastOutcome: NonCompletedStatus }
  | { type: "ignored-meta"; findingId: string }
  | { type: "halted"; episode: string; findingIds: string[] }
  | { type: "auto-settled" };

export interface RoundResult {
  /** "halted": a wait was recorded; "armed": only operational retries remain; "settled": nothing pending. */
  outcome: "halted" | "armed" | "settled";
  events: ConvergeEvent[];
}
