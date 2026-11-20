import type {
  Executor,
  StageEffect,
  StageFailureCause,
  StageJob,
  StagePorts,
  StageReport,
} from "./types.js";

export function runStage(
  job: StageJob,
  executor: Executor,
  ports: StagePorts,
): StageReport {
  const produced: StageEffect[] = [];
  let patch: string | undefined;

  const finish = (report: StageReport, cause?: StageFailureCause): StageReport => {
    ports.exportEvidence({
      jobId: job.id,
      executor: executor.name,
      verdict: report.verdict,
      effects: produced.map((effect) => ({ name: effect.name, verifiedOn: job.head })),
      ...(patch !== undefined ? { patch } : {}),
      attempts: 1,
      ...(cause !== undefined ? { cause: cause.kind } : {}),
    });
    return report;
  };

  if (job.repository?.canonical === undefined || job.repository.canonical === "") {
    const cause: StageFailureCause = { kind: "contract", detail: "repository.canonical is required" };
    return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, cause);
  }

  const inputs = new Map<string, unknown>();
  for (const name of executor.declaredInputs()) {
    try {
      inputs.set(name, ports.fetchInput(name));
    } catch {
      const cause: StageFailureCause = { kind: "input", name };
      return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, cause);
    }
  }

  const result = executor.execute(inputs);
  produced.push(...result.produced);
  patch = result.patch;

  if (result.claimed === "success") {
    return finish({
      verdict: "succeeded",
      jobId: job.id,
      executor: executor.name,
      effects: result.produced.map((effect) => ({ name: effect.name, verifiedOn: job.head })),
    });
  }
  const producedNames = new Set(result.produced.map((effect) => effect.name));
  const missing = job.requiredEffects.find((name) => !producedNames.has(name));
  const cause: StageFailureCause = { kind: "effect", name: missing ?? result.produced[0]?.name ?? "unknown" };
  return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, cause);
}
