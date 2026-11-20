import type { DeliveredChange, Finding, ReconcileResult } from "./model.js";
import type { DispositionLedger, VerificationPort } from "./ports.js";

/**
 * Reconcile prior review findings against a completed delivery.
 *
 * For every finding, verify the repair through the trusted verification port:
 * probe each required check at each claim site and at the sites the
 * delivery's published site correspondence binds to it, bind the returned
 * evidence to this delivery's head and commit, and decide a disposition —
 * `fixed`, `kept_open` with a reason and retry context, or `regressed`.
 * Evidence bound to another head or commit is recorded as `stale` and never
 * applied here. Each disposition is persisted to the ledger bound to this
 * delivery's head and commit, exactly once per finding and delivery.
 */
export function reconcile(
  _priorFindings: readonly Finding[],
  _deliveredChange: DeliveredChange,
  _evidence: VerificationPort,
  _ledger: DispositionLedger,
): ReconcileResult {
  throw new Error("reconcile is not implemented");
}
