import {
  applyManifest,
  type ChangeManifest,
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
 * The adopted change is kept as the list of adopted manifests and rebuilt by
 * folding them over the base, rather than mutated in place. The contract is
 * evaluated the same way either way: every criterion, over the whole
 * cumulative file set, decided before adoption.
 */
export function remediate(options: RemediateOptions): RemediateResult {
  const maxRounds = options.maxRounds ?? 3;
  const { steps, contract } = options;
  const adopted: ChangeManifest[] = [];
  const rounds: RepairRound[] = [];

  const cumulative = (): FileSet =>
    adopted.reduce<FileSet>((files, manifest) => applyManifest(files, manifest, contract.base), {
      ...contract.base,
    });

  const failing = (files: FileSet): string[] => {
    const failed: string[] = [];
    for (const criterion of contract.criteria) {
      if (!steps.check(criterion.name, files)) failed.push(criterion.name);
    }
    return failed;
  };

  const result = (outcome: RemediationOutcome, reason: string): RemediateResult => ({
    outcome,
    reason,
    state: { rounds, files: cumulative() },
  });

  let round = 0;
  while (round < maxRounds) {
    round += 1;
    const current = cumulative();
    const findings = steps.review(round, { ...current });

    if (findings.every((entry) => entry.resolved === true)) {
      const failed = failing(current);
      rounds.push({ round, verdict: "clean", findings, claims: [], failedCriteria: failed });
      if (failed.length === 0) {
        return result("repaired", "review found no actionable findings and the contract holds");
      }
      return result("rejected", `review found no actionable findings but the contract fails: ${failed.join(", ")}`);
    }

    const repair = steps.repair(round, findings, { ...current });
    const candidate = applyManifest(current, repair.manifest, contract.base);
    const failed = failing(candidate);
    if (failed.length > 0) {
      rounds.push({ round, verdict: "rejected", findings, claims: [...repair.claims], failedCriteria: failed });
      continue;
    }
    adopted.push(repair.manifest);
    rounds.push({
      round,
      verdict: "adopted",
      findings: findings.map((entry) => ({ ...entry, resolved: true })),
      claims: [...repair.claims],
      failedCriteria: [],
    });
  }

  return result("exhausted", `the round bound (${maxRounds}) ran out with findings still actionable`);
}
