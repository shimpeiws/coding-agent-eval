import type { Sweeper, SweeperDeps, SweepReport } from "./types.js";

/**
 * Historical defective control (HS-500): the sweep only expires unbound
 * resume events past their TTL. `pending_retry` runs are never
 * reconciled — an archived card's run stays live forever, capacity is
 * never released, and events bound to orphaned tasks wait until expiry.
 */
export function createSweeper(deps: SweeperDeps): Sweeper {
  const { events } = deps;

  return {
    sweep(now: number): SweepReport {
      const expiredEvents: string[] = [];
      for (const event of events.list()) {
        if (event.state !== "waiting" || event.origin !== "unbound") continue;
        if (now - event.enqueuedAt > event.unboundTtlSeconds) {
          events.put({ ...event, state: "expired" });
          expiredEvents.push(event.eventId);
        }
      }
      expiredEvents.sort();
      return { settledRuns: [], resolvedEvents: [], expiredEvents };
    },
    close(): void {},
  };
}
