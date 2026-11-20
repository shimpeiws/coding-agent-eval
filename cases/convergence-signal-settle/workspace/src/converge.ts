import type { ExpectedSignals, SignalFeed } from "./signals.js";

export interface ConvergeOptions {
  /** The remote the gate watches; each {@link SignalFeed.poll} is one tick. */
  feed: SignalFeed;
  /** The signal names the gate requires. */
  expect: ExpectedSignals;
  /**
   * Consecutive quiet polls the all-success resolution must hold before
   * the gate converges. A quiet poll is one in which no expected name's
   * resolution changed and the head stayed the same.
   */
  settleTicks: number;
  /** The maximum number of polls the gate performs before exhausting. */
  maxTicks: number;
}

/**
 * The terminal outcome of a convergence run. `"converged"` means every
 * required signal resolved successfully for the current head and stayed
 * resolved for the settle window; `"failed"` means a required signal
 * resolved to failure; `"exhausted"` means the budget ran out while at
 * least one required signal was still unresolved or pending.
 */
export type ConvergenceOutcome = "converged" | "failed" | "exhausted";

export interface ConvergeResult {
  outcome: ConvergenceOutcome;
  /** The head the outcome applies to. */
  head: string;
  /** The number of polls the gate performed. */
  ticks: number;
  /** A short, human-readable explanation of the outcome. */
  reason: string;
}

/**
 * Wait for the configured external signals to report success for the
 * current head.
 *
 * Each tick performs one {@link SignalFeed.poll}. An observation counts
 * only when its `head` equals the head the remote reported at the poll it
 * arrived in, and only when its `name` is configured in
 * {@link ConvergeOptions.expect}. An expected name resolves on the first
 * surface in `check-run`, `commit-status`, `review` order that carries an
 * observation for it; within that surface the greatest `seq` decides. A
 * resolved `"failure"` terminates the run unsuccessfully at that poll.
 * Convergence requires every expected name resolved to `"success"` for
 * `settleTicks` consecutive quiet polls; a head update or a changed
 * resolution restarts the window. When `maxTicks` polls pass without a
 * terminal outcome the run is `"exhausted"`, and `reason` names the
 * expected signals still unresolved.
 */
export function converge(_options: ConvergeOptions): ConvergeResult {
  throw new Error("convergence waiting is not implemented");
}
