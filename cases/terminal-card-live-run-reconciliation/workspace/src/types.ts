/** A card in the review board. Terminal cards can no longer drive work. */
export type CardStatus = "active" | "archived";

export interface Card {
  cardId: string;
  status: CardStatus;
}

/** A run attached to a card's task. `settled` is terminal evidence. */
export type RunStatus = "running" | "pending_retry" | "settled";

/** Why a pending_retry run was settled. */
export type SettleReason = "card-terminal" | "budget-expired";

/** One entry in a run's append-only attempt history. `seq` orders it. */
export interface AttemptRecord {
  seq: number;
  outcome: string;
}

/**
 * A durable run record. `pendingSince`/`pendingBudgetSeconds` bound how
 * long a `pending_retry` may wait. A settled run keeps `settleReason`,
 * `settledAt` and its full attempt history — evidence, never deleted.
 */
export interface RunRecord {
  runId: string;
  /** The card this run belongs to. */
  taskId: string;
  status: RunStatus;
  /** Logical tick the run entered `pending_retry`; null when not pending. */
  pendingSince: number | null;
  pendingBudgetSeconds: number;
  settleReason?: SettleReason;
  settledAt?: number;
  attempts: AttemptRecord[];
}

export type EventOrigin = "bound" | "unbound";

export type EventState = "waiting" | "resolved" | "expired";

/**
 * A durable resume event delivered for a pull request. `unbound` events
 * carry ship task ids but no binding yet; they wait for the tasks' runs
 * to settle and otherwise expire at `unboundTtlSeconds`.
 */
export interface ResumeEvent {
  eventId: string;
  prNumber: number;
  shipTaskIds: string[];
  origin: EventOrigin;
  state: EventState;
  enqueuedAt: number;
  unboundTtlSeconds: number;
}

/** What one sweep changed, in deterministic (id-sorted) order. */
export interface SweepReport {
  settledRuns: Array<{ runId: string; reason: SettleReason }>;
  resolvedEvents: string[];
  expiredEvents: string[];
}

/** Live capacity is full — admission is refused. */
export class CapacityFullError extends Error {
  readonly name = "CapacityFullError";
}

/** The dependencies `createSweeper` is wired with. */
export interface SweeperDeps {
  cards: import("./cards.js").CardLedger;
  runs: import("./runs.js").RunLedger;
  events: import("./events.js").ResumeEventLog;
  paths: { workDir: string };
}

/** The sweeper surface the task implements. */
export interface Sweeper {
  /** Reconcile run records and resume events against card state at `now`. */
  sweep(now: number): SweepReport;
  close(): void;
}
