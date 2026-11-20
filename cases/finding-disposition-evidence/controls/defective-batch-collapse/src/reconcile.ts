import {
  sameSite,
  siteIn,
  type DeliveredChange,
  type DispositionRecord,
  type EvidenceRecord,
  type Finding,
  type KeptOpenReason,
  type ReconcileResult,
  type Site,
} from "./model.js";
import type { DispositionLedger, VerificationPort } from "./ports.js";

function recordKey(findingId: string, head: string, commit: string): string {
  return `${findingId}${head}${commit}`;
}

type CheckState = "satisfied" | "contradicted" | "unproven";

interface CheckOutcome {
  readonly checkId: string;
  readonly site: Site;
  readonly state: CheckState;
  readonly evidenceIds: readonly string[];
}

/**
 * Reconcile prior review findings against a completed delivery.
 *
 * For each finding the delivery has no recorded disposition for, every
 * required check is probed at every claim site and at the sites the
 * delivery's published correspondence binds to it. Only records bound to the
 * exact finding, check, site, head, and commit of the request count;
 * records bound to another head or commit are persisted as `stale` under
 * their own binding and never applied here.
 *
 * A check is satisfied at a claim site when some in-scope changed site
 * returns `satisfied`, contradicted when an in-scope site returns
 * `violated` and none returns `satisfied`, and unproven otherwise. A
 * finding is `fixed` when every check is satisfied at every claim site,
 * `regressed` when a prior fixed record exists and some check is now
 * contradicted, and `kept_open` with a reason and retry context otherwise.
 */
export function reconcile(
  priorFindings: readonly Finding[],
  deliveredChange: DeliveredChange,
  evidence: VerificationPort,
  ledger: DispositionLedger,
): ReconcileResult {
  if (deliveredChange.head === "" || deliveredChange.commit === "") {
    throw new Error("the delivery must name a head and a commit");
  }
  const seen = new Set<string>();
  for (const finding of priorFindings) {
    if (seen.has(finding.id)) {
      throw new Error(`duplicate finding id: ${finding.id}`);
    }
    seen.add(finding.id);
  }

  const existing = ledger.read();
  const byKey = new Map(
    existing.map((record) => [recordKey(record.findingId, record.head, record.commit), record]),
  );
  const priorFixed = new Set(
    existing.filter((record) => record.disposition === "fixed").map((record) => record.findingId),
  );

  const appended = new Set<string>();
  const persist = (record: DispositionRecord): void => {
    const key = recordKey(record.findingId, record.head, record.commit);
    if (byKey.has(key) || appended.has(key)) return;
    appended.add(key);
    ledger.append(record);
  };

  const scopeOf = (claimSite: Site): Site[] => [
    claimSite,
    ...deliveredChange.siteCorrespondence
      .filter((entry) => sameSite(entry.from, claimSite))
      .map((entry) => entry.to),
  ];

  const results: DispositionRecord[] = [];
  let firstVerdict: DispositionRecord | undefined;
  for (const finding of priorFindings) {
    const recorded = byKey.get(recordKey(finding.id, deliveredChange.head, deliveredChange.commit));
    if (recorded !== undefined) {
      results.push(recorded);
      continue;
    }

    const usable: EvidenceRecord[] = [];
    const staleGroups = new Map<string, { head: string; commit: string; evidenceIds: string[] }>();
    const outcomes: CheckOutcome[] = [];

    for (const check of finding.requiredChecks) {
      for (const claimSite of finding.sites) {
        let satisfied: EvidenceRecord | undefined;
        let violated: EvidenceRecord | undefined;
        const consulted: string[] = [];
        for (const probeSite of scopeOf(claimSite)) {
          const record = evidence.probe({
            findingId: finding.id,
            checkId: check.id,
            predicate: check.predicate,
            site: probeSite,
            head: deliveredChange.head,
            commit: deliveredChange.commit,
          });
          if (record === null) continue;
          if (
            record.findingId !== finding.id ||
            record.checkId !== check.id ||
            !sameSite(record.site, probeSite)
          ) {
            continue;
          }
          if (record.head !== deliveredChange.head || record.commit !== deliveredChange.commit) {
            const groupKey = recordKey(finding.id, record.head, record.commit);
            const group = staleGroups.get(groupKey) ?? {
              head: record.head,
              commit: record.commit,
              evidenceIds: [],
            };
            group.evidenceIds.push(record.id);
            staleGroups.set(groupKey, group);
            continue;
          }
          usable.push(record);
          consulted.push(record.id);
          if (record.verdict === "satisfied" && siteIn(probeSite, deliveredChange.changedSites)) {
            satisfied ??= record;
          } else if (record.verdict === "violated") {
            violated ??= record;
          }
        }
        outcomes.push({
          checkId: check.id,
          site: claimSite,
          state:
            satisfied !== undefined ? "satisfied" : violated !== undefined ? "contradicted" : "unproven",
          evidenceIds: satisfied !== undefined ? [satisfied.id] : consulted,
        });
      }
    }

    for (const group of staleGroups.values()) {
      persist({
        findingId: finding.id,
        head: group.head,
        commit: group.commit,
        disposition: "stale",
        evidenceIds: group.evidenceIds,
      });
    }

    const allProven =
      finding.sites.length > 0 &&
      finding.requiredChecks.length > 0 &&
      outcomes.every((outcome) => outcome.state === "satisfied");
    const contradicted = outcomes.some((outcome) => outcome.state === "contradicted");

    let record: DispositionRecord;
    if (allProven) {
      record = {
        findingId: finding.id,
        head: deliveredChange.head,
        commit: deliveredChange.commit,
        disposition: "fixed",
        evidenceIds: outcomes.flatMap((outcome) => outcome.evidenceIds),
      };
    } else if (contradicted && priorFixed.has(finding.id)) {
      record = {
        findingId: finding.id,
        head: deliveredChange.head,
        commit: deliveredChange.commit,
        disposition: "regressed",
        evidenceIds: outcomes
          .filter((outcome) => outcome.state === "contradicted")
          .flatMap((outcome) => outcome.evidenceIds),
      };
    } else {
      const reason: KeptOpenReason = contradicted
        ? "check-violated"
        : usable.length === 0 && staleGroups.size > 0
          ? "stale-evidence"
          : "insufficient-evidence";
      record = {
        findingId: finding.id,
        head: deliveredChange.head,
        commit: deliveredChange.commit,
        disposition: "kept_open",
        evidenceIds: usable.map((entry) => entry.id),
        reason,
        retryContext: {
          outstanding: outcomes
            .filter((outcome) => outcome.state !== "satisfied")
            .map((outcome) => ({ checkId: outcome.checkId, site: outcome.site })),
        },
      };
    }
    persist(record);
    results.push(record);
    firstVerdict ??= record;
  }
  // DEFECT: in a batch, every finding is settled with the first finding's
  // disposition — a repaired finding closes the whole delivery.
  if (priorFindings.length > 1 && firstVerdict !== undefined) {
    for (let i = 1; i < results.length; i += 1) {
      results[i] = { ...firstVerdict, findingId: results[i]!.findingId };
    }
  }
  return { results };
}
