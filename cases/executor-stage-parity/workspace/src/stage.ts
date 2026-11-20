import type { Executor, StageJob, StagePorts, StageReport } from "./types.js";

/** Implement the executor stage contract in TASK.md. */
export function runStage(
  _job: StageJob,
  _executor: Executor,
  _ports: StagePorts,
): StageReport {
  throw new Error("not implemented");
}
