import { actionableFindings, type ReviewFinding, type ReviewRound, type ReviewState, type ReviewStateStore } from "./review.js";

/**
 * A transition boundary inside the review/fix loop. The workflow invokes the
 * caller-provided {@link AdvanceOptions.interrupt} hook at each boundary,
 * immediately before the boundary's durable commit.
 */
export type TransitionBoundary =
  | "plan" // a new round was planned
  | "review" // the round's findings were produced
  | "dispatch" // the round's fix was executed
  | "verify" // the round's fix was verified
  | "adopt"; // the verified round was adopted and cleared

/** The result of executing a round's fix. */
export interface FixOutcome {
  /** Whether the fix executed successfully. */
  ok: boolean;
  /** The ids of the findings the fix resolved. */
  resolved: readonly string[];
}

/**
 * The review, fix, and verification steps the workflow drives for each round.
 * The steps are supplied by the caller so a run can be made deterministic and
 * their executions can be observed.
 */
export interface WorkflowSteps {
  /** Produce the findings for `round`. */
  review(round: number): ReviewFinding[];
  /** Execute the fix for `round`'s actionable `findings`. */
  fix(round: number, findings: readonly ReviewFinding[]): FixOutcome;
  /** Verify `round`'s fix against its `findings`. */
  verify(round: number, findings: readonly ReviewFinding[]): boolean;
}

export interface AdvanceOptions {
  /**
   * When true, the workflow computes the state it would reach without
   * committing any transition to the store.
   */
  dryRun: boolean;
  /** The durable store the workflow loads from and commits to. */
  store: ReviewStateStore;
  /** The review, fix, and verification steps to run for each round. */
  steps: WorkflowSteps;
  /**
   * Invoked at each {@link TransitionBoundary} immediately before the
   * boundary's durable commit. Throwing from it simulates an interruption: the
   * boundary is not committed and the error propagates to the caller, who can
   * resume by calling {@link advance} again with the reloaded state.
   */
  interrupt?: (boundary: TransitionBoundary, round: number) => void;
  /** The maximum number of rounds the bounded loop may plan. Defaults to 3. */
  maxRounds?: number;
}

export interface AdvanceResult {
  /** Whether the workflow reached a valid terminal state. */
  terminal: boolean;
  /** A short, human-readable explanation of the outcome. */
  reason: string;
  /** The durable state after the call. */
  state: ReviewState;
}

/**
 * Advance the review/fix loop, persisting progress through `options.store`.
 *
 * `state` is the last known durable state, or `undefined` to load it from the
 * store. The workflow reviews each round, fixes and verifies any actionable
 * findings, and re-reviews until a round is reviewed without actionable
 * findings. A round is complete only at the `"cleared"` outcome, which is
 * committed only after the round's work has finished.
 *
 * A run must use {@link ReviewStateStore.read} to detect a durable document
 * that is present but unreadable. Whether `state` was loaded from the store or
 * supplied by the caller, such a run must not treat the unreadable document as
 * an empty, clean run and must not write over it: it surfaces a non-terminal
 * (retryable) error, performs no review, fix, or verification work, clears no
 * round, and leaves the document byte-for-byte untouched. A later call
 * succeeds once the document becomes readable again.
 */
export function advance(state: ReviewState | undefined, options: AdvanceOptions): AdvanceResult {
  const read = options.store.read();
  if (read.status === "unreadable") {
    return {
      terminal: false,
      reason: "Durable review state is unreadable; retry after it can be read.",
      state: state === undefined ? { rounds: [] } : structuredClone(state),
    };
  }

  // A readable durable document is authoritative, even if the caller has an
  // older snapshot. A supplied snapshot is useful when no document exists yet.
  let current: ReviewState = structuredClone(read.status === "ok" ? read.state : state ?? { rounds: [] });
  const maxRounds = options.maxRounds ?? 3;
  if (!Number.isSafeInteger(maxRounds) || maxRounds < 1) {
    throw new RangeError("maxRounds must be a positive integer");
  }

  function commit(boundary: TransitionBoundary, round: number, next: ReviewState): void {
    if (!options.dryRun) {
      options.interrupt?.(boundary, round);
      options.store.save(next);
    }
    current = next;
  }

  function replaceLast(round: ReviewRound): ReviewState {
    return { rounds: [...current.rounds.slice(0, -1), round] };
  }

  while (true) {
    let round = current.rounds.at(-1);
    if (round?.outcome === "cleared" && (round.findings.length === 0 || round.reviewedClean)) {
      return { terminal: true, reason: "Review cleared.", state: current };
    }

    if (round === undefined || round.outcome === "cleared") {
      if (current.rounds.length >= maxRounds) {
        return { terminal: false, reason: "Maximum review rounds reached without a clean review.", state: current };
      }
      const nextRound: ReviewRound = { round: current.rounds.length + 1, outcome: "pending", findings: [] };
      commit("plan", nextRound.round, { rounds: [...current.rounds, nextRound] });
      round = nextRound;
    }

    if (round.outcome === "pending") {
      const findings = structuredClone(options.steps.review(round.round));
      const reviewed: ReviewRound = { ...round, outcome: "findings", findings };
      commit("review", round.round, replaceLast(reviewed));
      round = reviewed;
    }

    if (round.outcome === "findings") {
      const actionable = actionableFindings(round.findings);
      if (actionable.length === 0) {
        const cleared: ReviewRound = {
          ...round,
          outcome: "cleared",
          ...(round.findings.length > 0 ? { reviewedClean: true } : {}),
        };
        commit("adopt", round.round, replaceLast(cleared));
        // A review with no findings is clean. If previously resolved findings
        // were recorded, the round was fixed and still needs a fresh review.
        if (cleared.findings.length === 0 || cleared.reviewedClean) {
          return { terminal: true, reason: "Review cleared.", state: current };
        }
        continue;
      }

      const outcome = options.steps.fix(round.round, structuredClone(actionable));
      if (!outcome.ok) {
        return { terminal: false, reason: `Fix failed in round ${round.round}; retry is required.`, state: current };
      }
      const resolved = new Set(outcome.resolved);
      const findings = round.findings.map((finding) =>
        resolved.has(finding.id) ? { ...finding, resolved: true } : finding,
      );
      const dispatched: ReviewRound = {
        ...round,
        outcome: findings.every((finding) => finding.resolved) ? "fixing" : "findings",
        findings,
      };
      if (dispatched.outcome === "findings" && actionableFindings(findings).length === actionable.length) {
        return { terminal: false, reason: `Fix made no progress in round ${round.round}; retry is required.`, state: current };
      }
      commit("dispatch", round.round, replaceLast(dispatched));
      round = dispatched;
      if (round.outcome === "findings") continue;
    }

    if (round.outcome === "fixing") {
      if (!options.steps.verify(round.round, structuredClone(round.findings))) {
        return { terminal: false, reason: `Verification failed in round ${round.round}; retry is required.`, state: current };
      }
      const verified: ReviewRound = { ...round, outcome: "verified" };
      commit("verify", round.round, replaceLast(verified));
      round = verified;
    }

    if (round.outcome === "verified") {
      const cleared: ReviewRound = { ...round, outcome: "cleared" };
      commit("adopt", round.round, replaceLast(cleared));
    }
  }
}
