import {
  siteIn,
  type DeliveredChange,
  type DispositionRecord,
  type Finding,
  type ReconcileResult,
} from "./model.js";
import type { DispositionLedger, VerificationPort } from "./ports.js";

/**
 * The historical defect, combined: the worker's own `fixed` declaration plus
 * the existence of a patch that touched a claim site is taken as proof — the
 * verification port is never consulted. Findings the worker did not claim are
 * dropped from the result entirely, and records are appended with no dedupe,
 * so a restart writes them again.
 */
export function reconcile(
  priorFindings: readonly Finding[],
  deliveredChange: DeliveredChange,
  evidence: VerificationPort,
  ledger: DispositionLedger,
): ReconcileResult {
  void evidence;
  const results: DispositionRecord[] = [];
  for (const finding of priorFindings) {
    const claimed = deliveredChange.declaredFixed.includes(finding.id);
    const touched = finding.sites.some((site) => siteIn(site, deliveredChange.changedSites));
    if (!claimed || !touched) continue;
    const record: DispositionRecord = {
      findingId: finding.id,
      head: deliveredChange.head,
      commit: deliveredChange.commit,
      disposition: "fixed",
      evidenceIds: [],
    };
    ledger.append(record);
    results.push(record);
  }
  return { results };
}
