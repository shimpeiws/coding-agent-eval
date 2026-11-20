import type { RunRecord, Sweeper, SweeperDeps, SweepReport } from "./types.js";

/**
 * Single-defect control: orphaned `pending_retry` runs are detected,
 * but instead of settling the record the sweep "requeues" it —
 * `pendingSince` resets to `now`, so the run stays live forever,
 * capacity is never released, and dependent events never resolve.
 */
export function createSweeper(deps: SweeperDeps): Sweeper {
  const { cards, runs } = deps;

  return {
    sweep(now: number): SweepReport {
      const settledRuns: SweepReport["settledRuns"] = [];
      for (const run of runs.list()) {
        if (run.status !== "pending_retry") continue;
        const card = cards.get(run.taskId);
        const orphaned = card !== undefined && card.status === "archived";
        const expired =
          run.pendingSince !== null && now - run.pendingSince > run.pendingBudgetSeconds;
        if (!orphaned && !expired) continue;
        const requeued: RunRecord = { ...run, pendingSince: now };
        runs.put(requeued);
      }
      return { settledRuns, resolvedEvents: [], expiredEvents: [] };
    },
    close(): void {},
  };
}
