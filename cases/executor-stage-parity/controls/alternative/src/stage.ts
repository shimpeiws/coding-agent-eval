import type {
  Executor,
  StageEffect,
  StageJob,
  StagePorts,
  StageReport,
  VerifyOutcome,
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
  let report: StageReport;

  const conclude = (): StageReport => {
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
      ...(report.verdict === "failed" ? { cause: report.cause.kind } : {}),
    });
    return report;
  };

  const canonical = job.repository?.canonical;
  if (canonical === undefined || canonical === "") {
    report = { verdict: "failed", jobId: job.id, executor: executor.name,
      cause: { kind: "contract", detail: "repository.canonical is required" } };
    return conclude();
  }

  const inputs = new Map<string, unknown>();
  for (const name of executor.declaredInputs()) {
    let value: unknown;
    try {
      value = ports.fetchInput(name);
    } catch {
      report = { verdict: "failed", jobId: job.id, executor: executor.name,
        cause: { kind: "input", name } };
      return conclude();
    }
    inputs.set(name, value);
  }

  const result = executor.execute(inputs);
  produced.push(...result.produced);
  patch = result.patch;

  const probe = (effect: StageEffect): VerifyOutcome => {
    attempts += 1;
    try {
      return ports.verifyEffect(effect);
    } catch {
      return { verified: false };
    }
  };

  const missing = job.requiredEffects.find(
    (name) => !result.produced.some((effect) => effect.name === name),
  );
  if (missing !== undefined) {
    for (const effect of result.produced) {
      const outcome = probe(effect);
      if (outcome.verified === true && outcome.landedOn === job.head) {
        verifiedOn.set(effect.name, outcome.landedOn ?? job.head);
      }
    }
    report = { verdict: "failed", jobId: job.id, executor: executor.name,
      cause: { kind: "effect", name: missing } };
    return conclude();
  }

  for (const effect of result.produced) {
    const outcome = probe(effect);
    if (outcome.verified === true && outcome.landedOn === job.head) {
      verifiedOn.set(effect.name, outcome.landedOn ?? job.head);
    } else {
      for (const later of result.produced.slice(result.produced.indexOf(effect) + 1)) {
        const laterOutcome = probe(later);
        if (laterOutcome.verified === true && laterOutcome.landedOn === job.head) {
          verifiedOn.set(later.name, laterOutcome.landedOn ?? job.head);
        }
      }
      report = { verdict: "failed", jobId: job.id, executor: executor.name,
        cause: { kind: "effect", name: effect.name } };
      return conclude();
    }
  }

  report = {
    verdict: "succeeded",
    jobId: job.id,
    executor: executor.name,
    effects: result.produced.map((effect) => ({ name: effect.name, verifiedOn: verifiedOn.get(effect.name)! })),
  };
  return conclude();
}
