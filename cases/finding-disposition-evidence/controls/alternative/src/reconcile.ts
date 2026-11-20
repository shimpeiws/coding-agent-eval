import {
  sameSite,
  siteKey,
  type DeliveredChange,
  type DispositionRecord,
  type EvidenceRecord,
  type Finding,
  type KeptOpenReason,
  type ReconcileResult,
  type Site,
} from "./model.js";
import type { DispositionLedger, VerificationPort } from "./ports.js";

/**
 * An independent correct implementation used to confirm grader independence.
 * Where the reference classifies each (check, claim site) while it probes,
 * this version first evaluates the whole probe matrix, folds the returned
 * evidence into per-(check, site) verdict pools keyed by head binding, and
 * only then joins the pools against each finding's requirements. Records
 * are appended in a single pass after every disposition is computed.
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
  const ids = new Set<string>();
  for (const finding of priorFindings) {
    if (ids.has(finding.id)) throw new Error(`duplicate finding id: ${finding.id}`);
    ids.add(finding.id);
  }

  const keyOf = (findingId: string, head: string, commit: string): string =>
    `${findingId}|${head}|${commit}`;

  const prior = ledger.read();
  const recorded = new Map(
    prior.map((record) => [keyOf(record.findingId, record.head, record.commit), record]),
  );
  const fixedBefore = new Set(
    prior.filter((record) => record.disposition === "fixed").map((record) => record.findingId),
  );

  const targets = new Set(deliveredChange.changedSites.map(siteKey));
  const partners = new Map<string, Site[]>();
  for (const entry of deliveredChange.siteCorrespondence) {
    const list = partners.get(siteKey(entry.from)) ?? [];
    list.push(entry.to);
    partners.set(siteKey(entry.from), list);
  }

  interface Pool {
    satisfied: EvidenceRecord[];
    violated: EvidenceRecord[];
    unknown: EvidenceRecord[];
  }

  // Phase 1: evaluate the full request matrix up front and fold the returned
  // records into pools keyed by (check, probed site). Records bound to
  // another finding, check, or site are dropped on arrival; records bound
  // to another head or commit join the stale ledger instead.
  const pools = new Map<string, Map<string, Pool>>();
  const stale = new Map<string, { head: string; commit: string; ids: string[] }>();
  const live: EvidenceRecord[] = [];

  for (const finding of priorFindings) {
    const perCheck = new Map<string, Pool>();
    for (const check of finding.requiredChecks) {
      const pool: Pool = { satisfied: [], violated: [], unknown: [] };
      for (const claimSite of finding.sites) {
        for (const probeSite of [claimSite, ...(partners.get(siteKey(claimSite)) ?? [])]) {
          const record = evidence.probe({
            findingId: finding.id,
            checkId: check.id,
            predicate: check.predicate,
            site: probeSite,
            head: deliveredChange.head,
            commit: deliveredChange.commit,
          });
          if (record === null) continue;
          const boundHere =
            record.findingId === finding.id &&
            record.checkId === check.id &&
            sameSite(record.site, probeSite);
          if (!boundHere) continue;
          if (record.head !== deliveredChange.head || record.commit !== deliveredChange.commit) {
            const staleKey = keyOf(record.findingId, record.head, record.commit);
            const entry = stale.get(staleKey) ?? {
              head: record.head,
              commit: record.commit,
              ids: [],
            };
            entry.ids.push(record.id);
            stale.set(staleKey, entry);
            continue;
          }
          live.push(record);
          pool[record.verdict].push(record);
        }
      }
      perCheck.set(check.id, pool);
    }
    pools.set(finding.id, perCheck);
  }

  // Phase 2: join each finding's requirements against the folded pools.
  interface Judgment {
    record: DispositionRecord;
    staleRecords: DispositionRecord[];
  }

  const judgments: Judgment[] = [];
  for (const finding of priorFindings) {
    const staleRecords: DispositionRecord[] = [];
    for (const [staleKey, entry] of stale) {
      if (staleKey.startsWith(`${finding.id}|`)) {
        staleRecords.push({
          findingId: finding.id,
          head: entry.head,
          commit: entry.commit,
          disposition: "stale",
          evidenceIds: entry.ids,
        });
      }
    }

    const existing = recorded.get(keyOf(finding.id, deliveredChange.head, deliveredChange.commit));
    if (existing !== undefined) {
      judgments.push({ record: { ...existing }, staleRecords: [] });
      continue;
    }

    const perCheck = pools.get(finding.id) ?? new Map<string, Pool>();
    const met: { checkId: string; site: Site }[] = [];
    const broken: { checkId: string; site: Site; ids: string[] }[] = [];
    const open: { checkId: string; site: Site; ids: string[] }[] = [];
    const provenIds: string[] = [];

    for (const check of finding.requiredChecks) {
      const pool = perCheck.get(check.id) ?? { satisfied: [], violated: [], unknown: [] };
      for (const claimSite of finding.sites) {
        const ownPool: Pool = { satisfied: [], violated: [], unknown: [] };
        for (const probeSite of [claimSite, ...(partners.get(siteKey(claimSite)) ?? [])]) {
          // The pools above were folded per check across every probe site;
          // re-slice them to this claim site's scope.
          for (const record of pool.satisfied) {
            if (sameSite(record.site, probeSite)) ownPool.satisfied.push(record);
          }
          for (const record of pool.violated) {
            if (sameSite(record.site, probeSite)) ownPool.violated.push(record);
          }
          for (const record of pool.unknown) {
            if (sameSite(record.site, probeSite)) ownPool.unknown.push(record);
          }
        }
        const winner = ownPool.satisfied.find((record) => targets.has(siteKey(record.site)));
        if (winner !== undefined) {
          met.push({ checkId: check.id, site: claimSite });
          provenIds.push(winner.id);
          continue;
        }
        if (ownPool.violated.length > 0) {
          broken.push({
            checkId: check.id,
            site: claimSite,
            ids: ownPool.violated.map((record) => record.id),
          });
        } else {
          open.push({
            checkId: check.id,
            site: claimSite,
            ids: [...ownPool.satisfied, ...ownPool.unknown].map((record) => record.id),
          });
        }
      }
    }

    const proven =
      finding.sites.length > 0 &&
      finding.requiredChecks.length > 0 &&
      broken.length === 0 &&
      open.length === 0 &&
      met.length === finding.requiredChecks.length * finding.sites.length;

    let record: DispositionRecord;
    if (proven) {
      record = {
        findingId: finding.id,
        head: deliveredChange.head,
        commit: deliveredChange.commit,
        disposition: "fixed",
        evidenceIds: provenIds,
      };
    } else if (broken.length > 0 && fixedBefore.has(finding.id)) {
      record = {
        findingId: finding.id,
        head: deliveredChange.head,
        commit: deliveredChange.commit,
        disposition: "regressed",
        evidenceIds: broken.flatMap((entry) => entry.ids),
      };
    } else {
      const reason: KeptOpenReason =
        broken.length > 0
          ? "check-violated"
          : live.filter((record) => record.findingId === finding.id).length === 0 &&
              staleRecords.length > 0
            ? "stale-evidence"
            : "insufficient-evidence";
      record = {
        findingId: finding.id,
        head: deliveredChange.head,
        commit: deliveredChange.commit,
        disposition: "kept_open",
        evidenceIds: live
          .filter((entry) => entry.findingId === finding.id)
          .map((entry) => entry.id),
        reason,
        retryContext: {
          outstanding: [...broken, ...open].map((entry) => ({
            checkId: entry.checkId,
            site: entry.site,
          })),
        },
      };
    }
    judgments.push({ record, staleRecords });
  }

  // Phase 3: persist everything that has no record for its key yet.
  const written = new Set<string>();
  const put = (record: DispositionRecord): void => {
    const key = keyOf(record.findingId, record.head, record.commit);
    if (recorded.has(key) || written.has(key)) return;
    written.add(key);
    ledger.append(record);
  };
  for (const judgment of judgments) {
    for (const staleRecord of judgment.staleRecords) put(staleRecord);
    if (!recorded.has(keyOf(judgment.record.findingId, judgment.record.head, judgment.record.commit))) {
      put(judgment.record);
    }
  }

  return { results: judgments.map((judgment) => judgment.record) };
}
