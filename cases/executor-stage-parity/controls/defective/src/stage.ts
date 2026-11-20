import type { Executor, StageJob, StagePorts, StageReport } from "./types.js";

export function runStage(
  job: StageJob,
  executor: Executor,
  ports: StagePorts,
): StageReport {
  void ports;
  const result = executor.execute(new Map());
  if (result.claimed === "success") {
    return { verdict: "succeeded", jobId: job.id, executor: executor.name, effects: [] };
  }
  return {
    verdict: "failed",
    jobId: job.id,
    executor: executor.name,
    cause: { kind: "effect", name: "unknown" },
  };
}
