export interface Clock { now(): number }
export interface Tier { name: string; reserveUnits: number }
export interface Policy {
  lifecycleMs: number;
  attemptMs: number;
  budgetUnits: number;
  maxAttempts: number;
  tiers: readonly Tier[];
}
export interface AttemptContext {
  attempt: number;
  tier: string;
  deadlineMs: number;
  reserveUnits: number;
}
export interface Receipt { id: string; units: number }
export interface Executor {
  prepare(context: AttemptContext): { kind: "ready" | "retryable" | "fatal" };
  run(context: AttemptContext): {
    kind: "success" | "retryable" | "fatal" | "timeout";
    receipts: readonly Receipt[];
  };
}
export type StopReason = "success" | "time-budget" | "cost-budget" | "attempt-limit" | "fatal";
export interface LifecycleReport {
  status: "succeeded" | "stopped";
  reason: StopReason;
  attempts: number;
  elapsedMs: number;
  spentUnits: number;
  chargedReceipts: Receipt[];
}
