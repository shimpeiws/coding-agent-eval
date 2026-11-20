import type {
  Disposition,
  Origin,
  PrRecord,
  RoutedEvent,
  Router,
  RouterDeps,
  RoutingResult,
  RunRecord,
} from "./types.js";

const ISSUE_BRANCH = /^issue-(\d+(?:-\d+)*)-agent$/;
const RUN_MARKER = /^run:(\S+)$/;
const SALVAGE_REF = /salvage of run (\S+)/;

interface Verdict {
  disposition: Disposition;
  origin?: Origin;
  runId?: string;
}

function parseIssueIds(headBranch: string): number[] | undefined {
  const match = ISSUE_BRANCH.exec(headBranch);
  if (match === null || match[1] === undefined) return undefined;
  return match[1].split("-").map((part) => Number.parseInt(part, 10));
}

function sameSet(a: number[], b: number[]): boolean {
  return new Set(a).size === new Set(b).size && a.every((x) => new Set(b).has(x));
}

function runRefs(prRecord: PrRecord): string[] {
  const refs: string[] = [];
  for (const marker of prRecord.markers) {
    const match = RUN_MARKER.exec(marker);
    if (match?.[1] !== undefined) refs.push(match[1]);
  }
  const salvage = SALVAGE_REF.exec(prRecord.body);
  if (salvage?.[1] !== undefined) refs.push(salvage[1]);
  return refs;
}

/**
 * The reference router keeps no state of its own: the durable event log
 * is the source of truth for what each event was decided as, so idempotent
 * redelivery and parked-event resolution survive restarts for free.
 */
export function createRouter(deps: RouterDeps): Router {
  const { pullRequests, runs, converge, events } = deps;

  const shipRecords = (): RunRecord[] => runs.records().filter((run) => run.kind === "ship");

  /** Each event's latest durable record — the current state per the contract. */
  const latest = (): Map<string, RoutedEvent> => {
    const map = new Map<string, RoutedEvent>();
    for (const entry of events.all()) map.set(entry.eventId, entry);
    return map;
  };

  const liveUnboundShip = (): boolean =>
    shipRecords().some((run) => run.status === "live" && run.pr === null);

  const managed = (prNumber: number): boolean =>
    shipRecords().some((run) => run.pr === prNumber);

  /** Verified claims and unverifiable lane signals for one PR. */
  function provenance(prRecord: PrRecord): { claims: Set<string>; signals: number } {
    const claims = new Set<string>();
    let signals = 0;
    const ships = shipRecords();
    for (const run of ships) {
      if (run.branch !== undefined && run.branch === prRecord.headBranch) claims.add(run.runId);
      // Defect: a ship record carrying no PR identity still counts as a
      // claim on any PR — pr:null is treated as provenance.
      if (run.pr === null) claims.add(run.runId);
    }
    const issueIds = parseIssueIds(prRecord.headBranch);
    if (issueIds !== undefined) {
      const claiming = ships.filter((run) => sameSet(run.issues, issueIds));
      if (claiming.length === 0) signals += 1;
      for (const run of claiming) claims.add(run.runId);
    }
    for (const ref of runRefs(prRecord)) {
      const record = runs.get(ref);
      if (record !== undefined && record.kind === "ship") claims.add(ref);
      else signals += 1;
    }
    if (runs.records().some((run) => run.kind === "shadow" && run.pr === prRecord.number)) signals += 1;
    return { claims, signals };
  }

  function judge(prNumber: number): Verdict {
    if (managed(prNumber)) return { disposition: "bound", origin: "managed" };
    const prRecord = pullRequests.get(prNumber);
    const { claims, signals } =
      prRecord === undefined
        ? {
            claims: new Set<string>(),
            signals: runs.records().some((run) => run.kind === "shadow" && run.pr === prNumber) ? 1 : 0,
          }
        : provenance(prRecord);
    if (claims.size === 1) return { disposition: "bound", origin: "proven", runId: [...claims][0] };
    if (claims.size > 1) return { disposition: "quarantined" };
    if (liveUnboundShip()) return { disposition: "parked" };
    return signals > 0 ? { disposition: "quarantined" } : { disposition: "dropped" };
  }

  function admit(prNumber: number, verdict: Verdict, eventId: string): RoutingResult {
    const result: RoutingResult = { eventId, disposition: verdict.disposition };
    if (verdict.disposition === "bound") {
      result.origin = verdict.origin;
      result.convergeCardId = converge
        .mint({ pr: prNumber, origin: verdict.origin!, eventId })
        .cardId;
    }
    return result;
  }

  function record(result: RoutingResult, notice: { pr: number; findings: { id: string }[] }): void {
    events.append({
      kind: "resume-event",
      eventId: result.eventId,
      pr: notice.pr,
      disposition: result.disposition,
      origin: result.origin,
      convergeCardId: result.convergeCardId,
      findingCount: notice.findings.length,
      findingIds: notice.findings.map((finding) => finding.id),
    });
  }

  return {
    route(notice) {
      const existing = latest().get(notice.eventId);
      if (existing !== undefined) {
        return {
          eventId: existing.eventId,
          disposition: existing.disposition as Disposition,
          origin: existing.origin,
          convergeCardId: existing.convergeCardId,
        };
      }
      const verdict = judge(notice.pr);
      const result = admit(notice.pr, verdict, notice.eventId);
      record(result, notice);
      return result;
    },

    drain() {
      const resolved: RoutingResult[] = [];
      const parked: string[] = [];
      for (const entry of latest().values()) {
        if (entry.disposition !== "parked") continue;
        const verdict = judge(entry.pr);
        if (verdict.disposition === "parked") {
          parked.push(entry.eventId);
          continue;
        }
        const result: RoutingResult = {
          eventId: entry.eventId,
          disposition: verdict.disposition === "bound" ? "bound" : "quarantined",
        };
        if (verdict.disposition === "bound") {
          result.origin = "unbound";
          result.convergeCardId = converge.mint({ pr: entry.pr, origin: "unbound", eventId: entry.eventId }).cardId;
        }
        events.append({
          kind: "resume-event",
          eventId: entry.eventId,
          pr: entry.pr,
          disposition: result.disposition,
          origin: result.origin,
          convergeCardId: result.convergeCardId,
          findingCount: entry.findingCount,
          findingIds: entry.findingIds,
        });
        resolved.push(result);
      }
      return { resolved, parked };
    },

    close() {},
  };
}
