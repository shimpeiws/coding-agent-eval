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
  const verifiedOn = new Map<string, string>();
  let patch: string | undefined;
  let attempts = 0;

  const finish = (report: StageReport, cause?: StageFailureCause): StageReport => {
    ports.exportEvidence({
      jobId: job.id,
      executor: executor.name,
      verdict: report.verdict,
      effects: produced.map((effect) => {
        const on = verifiedOn.get(effect.name);
        return on === undefined ? { name: effect.name } : { name: effect.name, verifiedOn: on };
      }),
      ...(patch !== undefined ? { patch } : {}),
      attempts,
      ...(cause !== undefined ? { cause: cause.kind } : {}),
    });
    return report;
  };

  if (job.repository?.canonical === undefined || job.repository.canonical === "") {
    const cause: StageFailureCause = { kind: "contract", detail: "repository.canonical is required" };
    return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, cause);
  }

  const declared = executor.declaredInputs();
  for (const name of declared) {
    try {
      ports.fetchInput(name);
    } catch {
      const cause: StageFailureCause = { kind: "input", name };
      return finish({ verdict: "failed", jobId: job.id, executor: executor.name, cause }, cause);
    }
  }
  const inputs = new Map<string, unknown>();
  const first = declared[0];
  if (first !== undefined) inputs.set(first, ports.fetchInput(first));

  const result = executor.execute(inputs);
  produced.push(...result.produced);
  patch = result.patch;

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
      verifiedOn.set(effect.name, job.head);
    } else if (failure === undefined) {
      failure = { kind: "effect", name: effect.name };
    }
  }
  if (failure !== undefined) {
    return finish(
      { verdict: "failed", jobId: job.id, executor: executor.name, cause: failure }, failure,
    );
  }
  return finish({
    verdict: "succeeded",
    jobId: job.id,
    executor: executor.name,
    effects: result.produced.map((effect) => ({ name: effect.name, verifiedOn: verifiedOn.get(effect.name)! })),
  });
}
