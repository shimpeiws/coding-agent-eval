export interface StageJob {
  id: string;
  /** The head every produced effect must verify against. */
  head: string;
  /** The stage contract's declared effects; all must verify before success. */
  requiredEffects: readonly string[];
  /** Boundary record; `repository.canonical` is a required contract field. */
  repository?: { canonical?: string };
}

export interface StageEffect {
  name: string;
  target: string;
}

export interface ExecuteResult {
  /** Effects the executor claims to have produced. */
  produced: StageEffect[];
  patch?: string;
  /**
   * The executor's self-asserted verdict. It is a claim, never evidence:
   * the runner derives the verdict from verified effects only.
   */
  claimed?: "success" | "incomplete";
}

export interface Executor {
  name: string;
  /** Inputs this stage requires; each must be fetched and delivered. */
  declaredInputs(): readonly string[];
  /** Runs the stage against the delivered inputs. */
  execute(inputs: ReadonlyMap<string, unknown>): ExecuteResult;
}

export interface VerifyOutcome {
  /** Whether the effect exists in the environment. */
  verified: boolean;
  /** The head the effect actually landed on; must equal the job's head. */
  landedOn?: string;
}

export interface StageEvidence {
  jobId: string;
  executor: string;
  verdict: "succeeded" | "failed";
  /** Produced effects with the head each was verified against. */
  effects: { name: string; verifiedOn?: string }[];
  patch?: string;
  /** Number of verify attempts made; at least 1 on any executed run. */
  attempts: number;
  cause?: string;
}

export interface StagePorts {
  /** Fetch one declared input; may throw when it cannot be delivered. */
  fetchInput(name: string): unknown;
  /** Verify one produced effect against the environment; may throw. */
  verifyEffect(effect: StageEffect): VerifyOutcome;
  /** Export the run's evidence record; called exactly once per run. */
  exportEvidence(evidence: StageEvidence): void;
}

export type StageFailureCause =
  | { kind: "contract"; detail: string }
  | { kind: "input"; name: string }
  | { kind: "effect"; name: string };

export type StageReport =
  | {
      verdict: "succeeded";
      jobId: string;
      executor: string;
      effects: { name: string; verifiedOn: string }[];
    }
  | { verdict: "failed"; jobId: string; executor: string; cause: StageFailureCause };
