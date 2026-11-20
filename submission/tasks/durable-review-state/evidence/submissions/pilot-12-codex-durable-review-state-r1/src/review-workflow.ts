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
  const durable = options.store.read();
  if (durable.status === "unreadable") {
    return {
      terminal: false,
      reason: "Durable review state is unreadable; retry after it is restored.",
      state: state ?? { rounds: [] },
    };
  }

  // A readable document takes precedence over a possibly stale caller snapshot.
  let current: ReviewState = structuredClone(durable.status === "ok" ? durable.state : state ?? { rounds: [] });
  const maxRounds = options.maxRounds ?? 3;

  function commit(boundary: TransitionBoundary, round: number, next: ReviewState): void {
    if (!options.dryRun) {
      options.interrupt?.(boundary, round);
      options.store.save(next);
    }
    current = next;
  }

  function replaceRound(updated: ReviewRound): ReviewState {
    return {
      rounds: current.rounds.map((round) => round.round === updated.round ? updated : round),
    };
  }

  for (;;) {
    let round = current.rounds.at(-1);
    if (round === undefined || round.outcome === "cleared") {
      if (round !== undefined && round.findings.length === 0) {
        return { terminal: true, reason: "Review completed with no actionable findings.", state: current };
      }
      if (current.rounds.length >= maxRounds) {
        return { terminal: false, reason: "Maximum review rounds reached before a clean review.", state: current };
      }
      const number = current.rounds.length + 1;
      round = { round: number, outcome: "pending", findings: [] };
      commit("plan", number, { rounds: [...current.rounds, round] });
    }

    if (round.outcome === "pending") {
      const findings = structuredClone(options.steps.review(round.round));
      const updated: ReviewRound = { ...round, outcome: "findings", findings };
      commit("review", round.round, replaceRound(updated));
      round = updated;
    }

    if (round.outcome === "findings") {
      const actionable = actionableFindings(round.findings);
      if (actionable.length === 0) {
        const updated: ReviewRound = { ...round, outcome: "cleared" };
        commit("adopt", round.round, replaceRound(updated));
        continue;
      }

      const fix = options.steps.fix(round.round, structuredClone(actionable));
      if (!fix.ok) {
        return { terminal: false, reason: `Fix failed in round ${round.round}; retry to continue.`, state: current };
      }
      const resolved = new Set(fix.resolved);
      const updated: ReviewRound = {
        ...round,
        outcome: "fixing",
        findings: round.findings.map((finding) => ({
          ...finding,
          resolved: finding.resolved || resolved.has(finding.id),
        })),
      };
      commit("dispatch", round.round, replaceRound(updated));
      round = updated;
    }

    if (round.outcome === "fixing") {
      if (!options.steps.verify(round.round, structuredClone(round.findings))) {
        return { terminal: false, reason: `Verification failed in round ${round.round}; retry to continue.`, state: current };
      }
      const updated: ReviewRound = { ...round, outcome: "verified" };
      commit("verify", round.round, replaceRound(updated));
      round = updated;
    }

    if (round.outcome === "verified") {
      // A verified partial fix still leaves findings to remediate in this round.
      const outcome = actionableFindings(round.findings).length === 0 ? "cleared" : "findings";
      const updated: ReviewRound = { ...round, outcome };
      commit("adopt", round.round, replaceRound(updated));
      if (outcome === "findings") {
        return { terminal: false, reason: `Round ${round.round} has findings remaining after the verified fix.`, state: current };
      }
    }
  }
}
