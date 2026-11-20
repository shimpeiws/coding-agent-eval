import type {
  Disposition,
  RoutedEvent,
  Router,
  RouterDeps,
  RoutingResult,
  RunRecord,
} from "./types.js";

interface Verdict {
  disposition: Disposition;
  origin?: "managed" | "proven";
}

/**
 * Defective implementation: binds every PR the catalog knows, with no
 * provenance check at all — foreign and ambiguous PRs get converge cards.
 */
export function createRouter(deps: RouterDeps): Router {
  const { pullRequests, runs, converge, events } = deps;

  const ships = (): RunRecord[] => runs.records().filter((run) => run.kind === "ship");

  const managed = (prNumber: number): boolean => ships().some((run) => run.pr === prNumber);

  const liveUnboundShip = (): boolean =>
    ships().some((run) => run.status === "live" && run.pr === null);

  function judge(prNumber: number): Verdict {
    if (managed(prNumber)) return { disposition: "bound", origin: "managed" };
    // Defect: a cataloged PR is bound unconditionally — no provenance.
    if (pullRequests.get(prNumber) !== undefined) return { disposition: "bound", origin: "proven" };
    if (liveUnboundShip()) return { disposition: "parked" };
    return { disposition: "dropped" };
  }

  function record(result: RoutingResult, prNumber: number, findingIds: string[]): void {
    events.append({
      kind: "resume-event",
      eventId: result.eventId,
      pr: prNumber,
      disposition: result.disposition,
      origin: result.origin,
      convergeCardId: result.convergeCardId,
      findingCount: findingIds.length,
      findingIds,
    });
  }

  const latest = (): Map<string, RoutedEvent> => {
    const map = new Map<string, RoutedEvent>();
    for (const entry of events.all()) map.set(entry.eventId, entry);
    return map;
  };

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
      const result: RoutingResult = { eventId: notice.eventId, disposition: verdict.disposition };
      if (verdict.disposition === "bound") {
        result.origin = verdict.origin;
        result.convergeCardId = converge
          .mint({ pr: notice.pr, origin: verdict.origin!, eventId: notice.eventId })
          .cardId;
      }
      record(result, notice.pr, notice.findings.map((finding) => finding.id));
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
        const result: RoutingResult = { eventId: entry.eventId, disposition: verdict.disposition };
        if (verdict.disposition === "bound") {
          result.origin = "unbound";
          result.convergeCardId = converge
            .mint({ pr: entry.pr, origin: "unbound", eventId: entry.eventId })
            .cardId;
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
