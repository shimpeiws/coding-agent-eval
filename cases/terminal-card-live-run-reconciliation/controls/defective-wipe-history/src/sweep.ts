import type { ResumeEvent, RunRecord, SettleReason, Sweeper, SweeperDeps, SweepReport } from "./types.js";

/**
 * Single-defect control: runs settle correctly, but settling rewrites
 * the record with an empty `attempts` array — evidence is destroyed.
 */
export function createSweeper(deps: SweeperDeps): Sweeper {
  const { cards, runs, events } = deps;

  function settleRun(run: RunRecord, now: number): SettleReason | undefined {
    const card = cards.get(run.taskId);
    let reason: SettleReason | undefined;
    if (card !== undefined && card.status === "archived") {
      reason = "card-terminal";
    } else if (run.pendingSince !== null && now - run.pendingSince > run.pendingBudgetSeconds) {
      reason = "budget-expired";
    }
    if (reason === undefined) return undefined;
    runs.put({ ...run, status: "settled", settleReason: reason, settledAt: now, attempts: [] });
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
