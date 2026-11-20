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
 * Historical defective implementation: each round's verdict comes from the
 * repair's own claims and manifest — the original criteria are never
 * evaluated over the cumulative change, so a repair that fixes its finding
 * while breaking the contract is adopted and a clean review ends
 * "repaired" regardless of what the cumulative change contains.
 */
export function remediate(options: RemediateOptions): RemediateResult {
  const maxRounds = options.maxRounds ?? 3;
  const { steps, contract } = options;
  let cumulative: FileSet = { ...contract.base };
  const rounds: RepairRound[] = [];

  const finish = (outcome: RemediationOutcome, reason: string): RemediateResult => ({
    outcome,
    reason,
    state: { rounds, files: cumulative },
  });

  for (let round = 1; round <= maxRounds; round += 1) {
    const findings: RepairFinding[] = steps.review(round, { ...cumulative });
    if (findings.every((entry) => entry.resolved === true)) {
      rounds.push({ round, verdict: "clean", findings, claims: [], failedCriteria: [] });
      return finish("repaired", "review found no actionable findings");
    }

    const outcome = steps.repair(round, findings, { ...cumulative });
    cumulative = applyManifest(cumulative, outcome.manifest, contract.base);
    rounds.push({
      round,
      verdict: "adopted",
      findings: findings.map((entry) => ({ ...entry, resolved: true })),
      claims: [...outcome.claims],
      failedCriteria: [],
    });
  }

  return finish("exhausted", `the round bound (${maxRounds}) ran out with findings still actionable`);
}
