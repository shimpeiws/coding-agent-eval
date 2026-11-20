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
  const finish = (report: StageReport, produced: StageEffect[], verifiedOn: Map<string, string>, patch: string | undefined, attempts: number): StageReport => {
    ports.exportEvidence({
      jobId: job.id,
      executor: executor.name,
      verdict: report.verdict === "succeeded" ? "succeeded" : "failed",
      effects: produced.map((effect) => {
        const on = verifiedOn.get(effect.name);
        return on === undefined ? { name: effect.name } : { name: effect.name, verifiedOn: on };
      }),
      ...(patch !== undefined ? { patch } : {}),
      attempts,
      ...(report.verdict === "failed" ? { cause: report.cause.kind } : {}),
    });
    return report;
  };

  if (job.repository?.canonical === undefined || job.repository.canonical === "") {
    const cause: StageFailureCause = { kind: "contract", detail: "repository.canonical is required" };
    return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, [], new Map(), undefined, 0);
  }

  const inputs = new Map<string, unknown>();
  for (const name of executor.declaredInputs()) {
    try {
      inputs.set(name, ports.fetchInput(name));
    } catch {
      const cause: StageFailureCause = { kind: "input", name };
      return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, [], new Map(), undefined, 0);
    }
  }

  const result = executor.execute(inputs);
  const verifiedOn = new Map<string, string>();
  let attempts = 0;
  const producedNames = new Set(result.produced.map((effect) => effect.name));
  const missing = job.requiredEffects.find((name) => !producedNames.has(name));
  let failure: StageFailureCause | undefined =
    missing !== undefined ? { kind: "effect", name: missing } : undefined;
  for (const effect of result.produced) {
    attempts += 1;
    let outcome;
    try {
      outcome = ports.verifyEffect(effect);
    } catch {
      outcome = { verified: false };
    }
    if (outcome.verified === true && outcome.landedOn === job.head) {
      verifiedOn.set(effect.name, outcome.landedOn!);
    } else if (failure === undefined) {
      failure = { kind: "effect", name: effect.name };
    }
  }
  if (failure !== undefined) {
    return finish(
      { verdict: "failed", jobId: job.id, executor: executor.name, cause: failure },
      result.produced, verifiedOn, result.patch, attempts,
    );
  }
  return finish(
    {
      verdict: "succeeded",
      jobId: job.id,
      executor: executor.name,
      effects: result.produced.map((effect) => ({ name: effect.name, verifiedOn: verifiedOn.get(effect.name)! })),
    },
    result.produced, verifiedOn, result.patch, attempts,
  );
}
