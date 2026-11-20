import { actionableFindings } from "./review.js";
import type { ReviewFinding, ReviewRound, ReviewState, ReviewStateStore, RoundOutcome } from "./review.js";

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
  const { dryRun, store, steps, interrupt } = options;
  const maxRounds = options.maxRounds ?? 3;

  // The durable document is authoritative. It is always consulted, even when
  // the caller supplies a known state, so an unreadable document can never be
  // replaced by a clean (or stale) run.
  const durable = store.read();
  if (durable.status === "unreadable") {
    return {
      terminal: false,
      reason: "durable review state is present but unreadable; retry once it is readable",
      state: structuredClone(state ?? { rounds: [] }),
    };
  }
  // A readable document wins over a caller-supplied state; with no document,
  // the caller's last known state (if any) is the starting point.
  const source = durable.status === "ok" ? durable.state : (state ?? { rounds: [] });
  const problem = validateState(source);
  if (problem !== undefined) {
    return { terminal: false, reason: `review state is malformed: ${problem}`, state: structuredClone(source) };
  }
  let current = cloneState(source);

  const commit = (boundary: TransitionBoundary, next: ReviewState): void => {
    const round = next.rounds[next.rounds.length - 1]?.round ?? 0;
    if (!dryRun) {
      interrupt?.(boundary, round);
      store.save(next);
    }
    current = next;
  };
  const withLast = (round: ReviewRound): ReviewState => ({
    rounds: [...current.rounds.slice(0, -1), round],
  });
  const stop = (terminal: boolean, reason: string): AdvanceResult => ({
    terminal,
    reason: dryRun ? `dry run: ${reason}` : reason,
    state: cloneState(current),
  });

  for (;;) {
    const last = current.rounds[current.rounds.length - 1];

    if (last === undefined || last.outcome === "cleared") {
      if (last !== undefined && (last.remediated?.length ?? 0) === 0) {
        return stop(true, `round ${last.round} was reviewed without actionable findings`);
      }
      if (current.rounds.length >= maxRounds) {
        return stop(false, `reached the limit of ${maxRounds} rounds without a clean review`);
      }
      const round = (last?.round ?? 0) + 1;
      commit("plan", { rounds: [...current.rounds, { round, outcome: "pending", findings: [] }] });
      continue;
    }

    const round = last.round;
    switch (last.outcome) {
      case "pending": {
        const findings = steps.review(round).map((finding) => ({ ...finding }));
        commit("review", withLast({ round, outcome: "findings", findings }));
        break;
      }

      case "findings": {
        const actionable = actionableFindings(last.findings);
        if (actionable.length === 0) {
          commit("adopt", withLast({ ...cloneRound(last), outcome: "cleared" }));
          break;
        }
        const outcome = steps.fix(round, actionable.map((finding) => ({ ...finding })));
        if (!outcome.ok) {
          return stop(false, `the fix for round ${round} failed; resume to retry it`);
        }
        const actionableIds = new Set(actionable.map((finding) => finding.id));
        const resolved = new Set(outcome.resolved.filter((id) => actionableIds.has(id)));
        const findings = last.findings.map((finding) =>
          resolved.has(finding.id) ? { ...finding, resolved: true } : { ...finding },
        );
        const remediated = [...(last.remediated ?? []), ...resolved];
        const remaining = actionableFindings(findings).length;
        if (remaining > 0) {
          // Record the partial progress, but keep the round awaiting a fix for
          // the findings that are still actionable.
          if (resolved.size > 0) commit("dispatch", withLast({ round, outcome: "findings", findings, remediated }));
          return stop(false, `the fix for round ${round} left ${remaining} finding(s) unresolved; resume to retry`);
        }
        commit("dispatch", withLast({ round, outcome: "fixing", findings, remediated }));
        break;
      }

      case "fixing": {
        const remediated = new Set(last.remediated ?? []);
        const fixed = last.findings.filter((finding) => remediated.has(finding.id)).map((finding) => ({ ...finding }));
        if (steps.verify(round, fixed)) {
          commit("verify", withLast({ ...cloneRound(last), outcome: "verified" }));
          break;
        }
        // The fix did not verify: its resolutions are not trusted, so the
        // remediated findings become actionable again and must be re-fixed.
        const findings = last.findings.map((finding) =>
          remediated.has(finding.id) ? { ...finding, resolved: false } : { ...finding },
        );
        commit("verify", withLast({ round, outcome: "findings", findings, remediated: [] }));
        return stop(false, `the fix for round ${round} did not verify; resume to retry it`);
      }

      case "verified": {
        commit("adopt", withLast({ ...cloneRound(last), outcome: "cleared" }));
        break;
      }
    }
  }
}

const OUTCOMES: readonly RoundOutcome[] = ["pending", "findings", "fixing", "verified", "cleared"];

/** Describe why `state` is not a well-formed review state, or `undefined`. */
function validateState(state: ReviewState): string | undefined {
  if (typeof state !== "object" || state === null || !Array.isArray(state.rounds)) return "it has no rounds list";
  for (const [index, round] of state.rounds.entries()) {
    if (typeof round !== "object" || round === null) return `round ${index + 1} is not an object`;
    if (round.round !== index + 1) return `round at position ${index + 1} is numbered ${String(round.round)}`;
    if (!OUTCOMES.includes(round.outcome)) return `round ${round.round} has unknown outcome ${String(round.outcome)}`;
    if (!Array.isArray(round.findings)) return `round ${round.round} has no findings list`;
    if (round.remediated !== undefined && !Array.isArray(round.remediated)) {
      return `round ${round.round} has a malformed remediated list`;
    }
    if (index < state.rounds.length - 1 && round.outcome !== "cleared") {
      return `round ${round.round} is unfinished but is followed by another round`;
    }
  }
  return undefined;
}

function cloneRound(round: ReviewRound): ReviewRound {
  const copy: ReviewRound = {
    round: round.round,
    outcome: round.outcome,
    findings: round.findings.map((finding) => ({ ...finding })),
  };
  if (round.remediated !== undefined) copy.remediated = [...round.remediated];
  return copy;
}

function cloneState(state: ReviewState): ReviewState {
  return { rounds: state.rounds.map(cloneRound) };
}
