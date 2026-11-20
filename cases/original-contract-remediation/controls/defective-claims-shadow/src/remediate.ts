import {
  applyManifest,
  type FileSet,
  type RepairContract,
  type RepairFinding,
  type RemediationSteps,
} from "./contract.js";

export type RoundVerdict = "adopted" | "rejected" | "clean";

export interface RepairRound {
  round: number;
  verdict: RoundVerdict;
  findings: RepairFinding[];
  claims: readonly string[];
  failedCriteria: readonly string[];
}

export interface RemediationState {
  rounds: RepairRound[];
  files: FileSet;
}

export type RemediationOutcome = "repaired" | "rejected" | "exhausted";

export interface RemediateResult {
  outcome: RemediationOutcome;
  reason: string;
  state: RemediationState;
}

export interface RemediateOptions {
  contract: RepairContract;
  steps: RemediationSteps;
  maxRounds?: number;
}

/**
 * Single defect: a repair's claims shadow the original criteria. A
 * criterion the repair claims to satisfy is skipped during evaluation, so
 * a same-named claim substitutes for the real check.
 */
export function remediate(options: RemediateOptions): RemediateResult {
  const maxRounds = options.maxRounds ?? 3;
  const { steps, contract } = options;
  let cumulative: FileSet = { ...contract.base };
  const rounds: RepairRound[] = [];

  const failedCriteria = (files: FileSet, claimed: readonly string[]): string[] =>
    contract.criteria
      .filter((criterion) => !claimed.includes(criterion.name))
      .filter((criterion) => !steps.check(criterion.name, files))
      .map((criterion) => criterion.name);

  const finish = (outcome: RemediationOutcome, reason: string): RemediateResult => ({
    outcome,
    reason,
    state: { rounds, files: cumulative },
  });

  for (let round = 1; round <= maxRounds; round += 1) {
    const findings: RepairFinding[] = steps.review(round, { ...cumulative });
    const actionable = findings.filter((entry) => entry.resolved !== true);
    if (actionable.length === 0) {
      const failed = failedCriteria(cumulative, []);
      rounds.push({ round, verdict: "clean", findings, claims: [], failedCriteria: failed });
      return failed.length === 0
        ? finish("repaired", "review found no actionable findings and the contract holds")
        : finish("rejected", `review found no actionable findings but the contract fails: ${failed.join(", ")}`);
    }

    const outcome = steps.repair(round, findings, { ...cumulative });
    const candidate = applyManifest(cumulative, outcome.manifest, contract.base);
    const failed = failedCriteria(candidate, outcome.claims);
    if (failed.length === 0) {
      cumulative = candidate;
      rounds.push({
        round,
        verdict: "adopted",
        findings: findings.map((entry) => ({ ...entry, resolved: true })),
        claims: [...outcome.claims],
        failedCriteria: [],
      });
    } else {
      rounds.push({ round, verdict: "rejected", findings, claims: [...outcome.claims], failedCriteria: failed });
    }
  }

  return finish("exhausted", `the round bound (${maxRounds}) ran out with findings still actionable`);
}
