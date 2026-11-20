import type { Sweeper, SweeperDeps } from "./types.js";

/**
 * Task entry point. Implement the sweep contract described in
 * `task.md`: settle orphaned `pending_retry` runs, release live
 * capacity, resolve or expire unbound resume events — idempotently and
 * without destroying evidence.
 */
export function createSweeper(_deps: SweeperDeps): Sweeper {
  void _deps;
  return {
    sweep(): never {
      throw new Error("sweep is not implemented");
    },
    close(): void {},
  };
}
