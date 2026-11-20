import type { ResumeEvent, RunRecord, SettleReason, Sweeper, SweeperDeps, SweepReport } from "./types.js";

/**
 * Single-defect control: the card-terminal check works, but pending
 * budget expiry is ignored — a `pending_retry` run on an active card
 * past its budget stays live.
 */
export function createSweeper(deps: SweeperDeps): Sweeper {
  const { cards, runs, events } = deps;

  function settleRun(run: RunRecord, now: number): SettleReason | undefined {
    const card = cards.get(run.taskId);
    if (card === undefined || card.status !== "archived") return undefined;
    const reason: SettleReason = "card-terminal";
    runs.put({ ...run, status: "settled", settleReason: reason, settledAt: now });
    return reason;
  }

  function allTasksSettled(event: ResumeEvent): boolean {
    if (event.shipTaskIds.length === 0) return false;
    const settledTaskIds = new Set(
      runs
        .list()
        .filter((run) => run.status === "settled")
        .map((run) => run.taskId),
    );
    return event.shipTaskIds.every((taskId) => settledTaskIds.has(taskId));
  }

  return {
    sweep(now: number): SweepReport {
      const settledRuns: SweepReport["settledRuns"] = [];
      for (const run of runs.list()) {
        if (run.status !== "pending_retry") continue;
        const reason = settleRun(run, now);
        if (reason !== undefined) settledRuns.push({ runId: run.runId, reason });
      }
      settledRuns.sort((a, b) => a.runId.localeCompare(b.runId));

      const resolvedEvents: string[] = [];
      const expiredEvents: string[] = [];
      for (const event of events.list()) {
        if (event.state !== "waiting") continue;
        if (allTasksSettled(event)) {
          events.put({ ...event, state: "resolved" });
          resolvedEvents.push(event.eventId);
        } else if (event.origin === "unbound" && now - event.enqueuedAt > event.unboundTtlSeconds) {
          events.put({ ...event, state: "expired" });
          expiredEvents.push(event.eventId);
        }
      }
      resolvedEvents.sort();
      expiredEvents.sort();

      return { settledRuns, resolvedEvents, expiredEvents };
    },
    close(): void {},
  };
}
