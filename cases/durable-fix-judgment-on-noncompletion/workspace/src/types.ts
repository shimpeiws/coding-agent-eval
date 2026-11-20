export type NonCompletedStatus = "timed_out" | "failed" | "aborted";
export type RepairStatus = "completed" | NonCompletedStatus;
export type JudgmentKind = "fix" | "dismiss" | "accept";

export interface Finding {
  id: string;
  head: string;
  classification: "actionable" | "meta";
  detail: string;
}

export interface Judgment {
  findingId: string;
  kind: JudgmentKind;
}

export interface RetryContext {
  attempts: number;
  lastStatus: NonCompletedStatus;
  explanation: string;
  guidance?: string;
}

export interface RepairOutcome {
  status: RepairStatus;
  reason: string;
}

export interface RepairExecutor {
  repair(finding: Finding, context?: RetryContext): RepairOutcome;
}

export interface JudgmentLedger {
  judgment(findingId: string): Judgment | undefined;
  retry(findingId: string): RetryContext | undefined;
  isDischarged(findingId: string): boolean;
  recordAttempt(findingId: string, status: NonCompletedStatus, reason: string): void;
  complete(findingId: string): void;
}

export interface WaitRecord {
  runId: string;
  subject: string;
  findings: Finding[];
}

export type RoundEvent =
  | { type: "ignored" | "suppressed"; findingId: string }
  | { type: "dispatched"; findingId: string; context?: RetryContext }
  | { type: "armed"; findingId: string; status: NonCompletedStatus }
  | { type: "completed" | "budget-exhausted"; findingId: string }
  | { type: "halted"; findingIds: string[] };

export interface RoundResult {
  outcome: "settled" | "armed" | "budget-exhausted" | "halted";
  events: RoundEvent[];
}

export interface RoundPorts {
  ledger: JudgmentLedger;
  repair: RepairExecutor;
  wait(record: WaitRecord): void;
}

export interface RoundInput {
  subject: string;
  runId: string;
  head: string;
  findings: Finding[];
  retryLimit: number;
}
