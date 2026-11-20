import type {
  Executor,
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
  if (job.repository?.canonical === undefined || job.repository.canonical === "") {
    const cause: StageFailureCause = { kind: "contract", detail: "repository.canonical is required" };
    return { verdict: "failed", jobId: job.id, executor: executor.name, cause };
  }

  const inputs = new Map<string, unknown>();
  for (const name of executor.declaredInputs()) {
    try {
      inputs.set(name, ports.fetchInput(name));
    } catch {
      const cause: StageFailureCause = { kind: "input", name };
      return { verdict: "failed", jobId: job.id, executor: executor.name, cause };
    }
  }

  const result = executor.execute(inputs);
  const verifiedOn = new Map<string, string>();
  const producedNames = new Set(result.produced.map((effect) => effect.name));
  const missing = job.requiredEffects.find((name) => !producedNames.has(name));
  let failure: StageFailureCause | undefined =
    missing !== undefined ? { kind: "effect", name: missing } : undefined;
  for (const effect of result.produced) {
    let outcome;
    try {
      outcome = ports.verifyEffect(effect);
    } catch {
      outcome = { verified: false };
    }
    if (outcome.verified === true && outcome.landedOn === job.head) {
      verifiedOn.set(effect.name, job.head);
    } else if (failure === undefined) {
      failure = { kind: "effect", name: effect.name };
    }
  }
  if (failure !== undefined) {
    return { verdict: "failed", jobId: job.id, executor: executor.name, cause: failure };
  }
  return {
    verdict: "succeeded",
    jobId: job.id,
    executor: executor.name,
    effects: result.produced.map((effect) => ({ name: effect.name, verifiedOn: verifiedOn.get(effect.name)! })),
  };
}
