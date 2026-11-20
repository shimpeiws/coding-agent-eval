import type { FileSet, RepairContract, RepairFinding, RemediationSteps } from "./contract.js";

/** How one round's candidate change was decided. */
export type RoundVerdict =
  | "adopted" // the repair kept every original criterion; its manifest joined the cumulative change
  | "rejected" // the repair broke an original criterion; the cumulative change did not absorb it
  | "clean"; // review produced no actionable findings; the run ended here

export interface RepairRound {
  round: number;
  verdict: RoundVerdict;
  /** The findings the round's review produced. */
  findings: RepairFinding[];
  /** The check names the round's repair claimed, empty for a clean round. */
  claims: readonly string[];
  /** The original criteria that did not hold when the verdict was decided. */
  failedCriteria: readonly string[];
}

/** The durable record of a run: each round's verdict and the adopted change. */
export interface RemediationState {
  rounds: RepairRound[];
  /** The cumulative adopted change: the base plus every adopted manifest. */
  files: FileSet;
}

/**
 * The terminal outcome of a remediation run. `"repaired"` means the last
 * review produced no actionable findings and every original criterion holds
 * over the cumulative adopted change. `"rejected"` means review was clean
 * but the contract does not hold. `"exhausted"` means the round bound ran
 * out while findings were still actionable.
 */
export type RemediationOutcome = "repaired" | "rejected" | "exhausted";

export interface RemediateResult {
  outcome: RemediationOutcome;
  /** A short, human-readable explanation of the outcome. */
  reason: string;
  state: RemediationState;
}

export interface RemediateOptions {
  /** The original contract the cumulative change must preserve. */
  contract: RepairContract;
  /** The review, repair, and criterion-check steps to run for each round. */
  steps: RemediationSteps;
  /** The maximum number of rounds the bounded loop may run. Defaults to 3. */
  maxRounds?: number;
}

/**
 * Run the bounded repair loop over `options.contract`.
 *
 * Each round reviews the cumulative adopted change, repairs any actionable
 * findings, and decides the repair by evaluating every original criterion
 * over the change the repair would produce. A repair that keeps the contract
 * is adopted; a repair that breaks it is rejected and the cumulative change
 * is unchanged. A repair's claimed checks are advisory and never substitute
 * for evaluating the named original criteria. A reverted path restores its
 * base content in the cumulative change.
 *
 * The run ends `"repaired"` when a review produces no actionable findings
 * and the contract holds, `"rejected"` when review is clean but the contract
 * does not hold, and `"exhausted"` when `maxRounds` rounds pass with
 * findings still actionable. `result.state.files` reports the cumulative
 * adopted change and `result.state.rounds` each round's verdict.
 */
export function remediate(_options: RemediateOptions): RemediateResult {
  throw new Error("contract-preserving remediation is not implemented");
}
