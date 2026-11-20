import type { RunRecord, SettleReason, Sweeper, SweeperDeps, SweepReport } from "./types.js";

/**
 * Single-defect control: runs settle correctly, but every `waiting`
 * event resolves unconditionally — events for live or unknown tasks are
 * misbound instead of waiting for their own tasks to settle.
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
    runs.put({ ...run, status: "settled", settleReason: reason, settledAt: now });
    return reason;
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
      for (const event of events.list()) {
        if (event.state !== "waiting") continue;
        events.put({ ...event, state: "resolved" });
        resolvedEvents.push(event.eventId);
      }
      resolvedEvents.sort();

      return { settledRuns, resolvedEvents, expiredEvents: [] };
    },
    close(): void {},
  };
}
