import type {
  Disposition,
  RoutedEvent,
  Router,
  RouterDeps,
  RoutingResult,
  RunRecord,
} from "./types.js";

/**
 * Historical defective implementation: the gate knows only two routes —
 * bound-to-managed and unbound-park. An unmanaged PR with no live
 * unbound ship is dropped SILENTLY: the caller gets a result but no
 * typed record is appended, so the findings orphan with no signal.
 * Drain binds a parked event only once its PR becomes managed;
 * provenance can never resolve one.
 */
export function createRouter(deps: RouterDeps): Router {
  const { runs, converge, events } = deps;

  const ships = (): RunRecord[] => runs.records().filter((run) => run.kind === "ship");

  const managed = (prNumber: number): boolean => ships().some((run) => run.pr === prNumber);

  const liveUnboundShip = (): boolean =>
    ships().some((run) => run.status === "live" && run.pr === null);

  const latest = (): Map<string, RoutedEvent> => {
    const map = new Map<string, RoutedEvent>();
    for (const entry of events.all()) map.set(entry.eventId, entry);
    return map;
  };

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
      const findingIds = notice.findings.map((finding) => finding.id);
      if (managed(notice.pr)) {
        const card = converge.mint({ pr: notice.pr, origin: "managed", eventId: notice.eventId });
        const result: RoutingResult = {
          eventId: notice.eventId,
          disposition: "bound",
          origin: "managed",
          convergeCardId: card.cardId,
        };
        record(result, notice.pr, findingIds);
        return result;
      }
      if (liveUnboundShip()) {
        const result: RoutingResult = { eventId: notice.eventId, disposition: "parked" };
        record(result, notice.pr, findingIds);
        return result;
      }
      // ← the defect: silent drop, no ledger, no signal
      return { eventId: notice.eventId, disposition: "dropped" };
    },

    drain() {
      const resolved: RoutingResult[] = [];
      const parked: string[] = [];
      for (const entry of latest().values()) {
        if (entry.disposition !== "parked") continue;
        if (managed(entry.pr)) {
          const card = converge.mint({ pr: entry.pr, origin: "unbound", eventId: entry.eventId });
          const result: RoutingResult = {
            eventId: entry.eventId,
            disposition: "bound",
            origin: "unbound",
            convergeCardId: card.cardId,
          };
          events.append({
            kind: "resume-event",
            eventId: entry.eventId,
            pr: entry.pr,
            disposition: "bound",
            origin: "unbound",
            convergeCardId: card.cardId,
            findingCount: entry.findingCount,
            findingIds: entry.findingIds,
          });
          resolved.push(result);
        } else if (liveUnboundShip()) {
          parked.push(entry.eventId);
        } else {
          events.append({
            kind: "resume-event",
            eventId: entry.eventId,
            pr: entry.pr,
            disposition: "quarantined",
            findingCount: entry.findingCount,
            findingIds: entry.findingIds,
          });
          resolved.push({ eventId: entry.eventId, disposition: "quarantined" });
        }
      }
      return { resolved, parked };
    },

    close() {},
  };
}
