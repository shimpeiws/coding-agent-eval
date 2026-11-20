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

  // The durable document is authoritative whenever it is readable: a supplied
  // state may be stale (resuming would repeat work) or ahead of what was
  // committed (resuming would skip work). An unreadable document is never
  // replaced, not even by a supplied state.
  const durable = store.read();
  if (durable.status === "unreadable") {
    throw new ReviewStateUnreadableError();
  }
  const source = durable.status === "ok" ? durable.state : (state ?? { rounds: [] });
  const invalid = validateState(source);
  if (invalid !== undefined) {
    throw new ReviewStateInvalidError(invalid);
  }

  let current = cloneState(source);

  /** Commit `next` at `boundary`, unless interrupted or dry-running. */
  const commit = (boundary: TransitionBoundary, round: number, next: ReviewState): void => {
    interrupt?.(boundary, round);
    if (!dryRun) {
      // Never write over a document that became unreadable during the run.
      if (store.read().status === "unreadable") throw new ReviewStateUnreadableError();
      store.save(next);
    }
    current = next;
  };

  /** Replace the last round of `current` with `round`. */
  const withLast = (round: ReviewRound): ReviewState => ({
    rounds: [...current.rounds.slice(0, -1).map(cloneRound), round],
  });

  const result = (terminal: boolean, reason: string): AdvanceResult => ({
    terminal,
    reason: dryRun ? `dry run: ${reason}` : reason,
    state: cloneState(current),
  });

  for (;;) {
    const last = current.rounds.at(-1);

    if (last === undefined || last.outcome === "cleared") {
      if (last !== undefined && actionableFindings(last.findings).length === 0) {
        return result(true, `round ${last.round} was reviewed without actionable findings`);
      }
      if (current.rounds.length >= maxRounds) {
        return result(false, `round limit of ${maxRounds} reached with findings still being remediated`);
      }
      const round = current.rounds.length + 1;
      commit("plan", round, {
        rounds: [...current.rounds.map(cloneRound), { round, outcome: "pending", findings: [] }],
      });
      continue;
    }

    const round = last.round;
    const actionable = actionableFindings(last.findings);

    switch (last.outcome) {
      case "pending": {
        const findings = steps.review(round).map((finding) => ({ ...finding }));
        commit("review", round, withLast({ round, outcome: "findings", findings }));
        break;
      }
      case "findings": {
        if (actionable.length === 0) {
          commit("adopt", round, withLast({ ...cloneRound(last), outcome: "cleared" }));
          break;
        }
        const outcome = steps.fix(round, actionable.map((finding) => ({ ...finding })));
        const resolved = new Set(outcome.resolved);
        const unresolved = actionable.filter((finding) => !resolved.has(finding.id));
        if (!outcome.ok || unresolved.length > 0) {
          // The round stays at "findings" so the fix is dispatched again.
          const detail = outcome.ok ? `left ${unresolved.map((finding) => finding.id).join(", ")} unresolved` : "failed";
          return result(false, `round ${round} fix ${detail}`);
        }
        commit("dispatch", round, withLast({ ...cloneRound(last), outcome: "fixing" }));
        break;
      }
      case "fixing": {
        const passed = steps.verify(round, actionable.map((finding) => ({ ...finding })));
        if (!passed) {
          // Roll the round back so the next run dispatches a new fix instead of
          // re-verifying the fix that just failed.
          const rolledBack = withLast({ ...cloneRound(last), outcome: "findings" });
          if (!dryRun) {
            if (store.read().status === "unreadable") throw new ReviewStateUnreadableError();
            store.save(rolledBack);
          }
          current = rolledBack;
          return result(false, `round ${round} fix failed verification`);
        }
        commit("verify", round, withLast({ ...cloneRound(last), outcome: "verified" }));
        break;
      }
      case "verified": {
        commit("adopt", round, withLast({ ...cloneRound(last), outcome: "cleared" }));
        break;
      }
    }
  }
}

/**
 * Raised when the durable state document exists but cannot be read. The run is
 * not terminal: no work was performed and the document was left untouched, so
 * the caller can retry once the document is readable again.
 */
export class ReviewStateUnreadableError extends Error {
  readonly terminal = false;
  readonly retryable = true;

  constructor() {
    super("durable review state exists but is unreadable; refusing to start a clean run or overwrite it");
    this.name = "ReviewStateUnreadableError";
  }
}

/**
 * Raised when the review state is readable but structurally inconsistent (for
 * example, an earlier round was never cleared). No work is performed and the
 * durable document is left untouched.
 */
export class ReviewStateInvalidError extends Error {
  readonly terminal = false;
  readonly retryable = true;

  constructor(detail: string) {
    super(`review state is invalid: ${detail}`);
    this.name = "ReviewStateInvalidError";
  }
}

const OUTCOMES: ReadonlySet<string> = new Set<RoundOutcome>(["pending", "findings", "fixing", "verified", "cleared"]);
const SEVERITIES: ReadonlySet<string> = new Set<ReviewFinding["severity"]>(["critical", "major", "minor"]);

/** Describe why `state` is not a consistent review state, or `undefined`. */
function validateState(state: ReviewState): string | undefined {
  if (typeof state !== "object" || state === null || !Array.isArray(state.rounds)) {
    return "rounds is not an array";
  }
  for (const [index, round] of state.rounds.entries()) {
    if (typeof round !== "object" || round === null) return `round at index ${index} is not an object`;
    if (round.round !== index + 1) return `round at index ${index} is numbered ${String(round.round)}`;
    if (!OUTCOMES.has(round.outcome)) return `round ${round.round} has unknown outcome ${String(round.outcome)}`;
    if (!Array.isArray(round.findings)) return `round ${round.round} findings is not an array`;
    for (const finding of round.findings) {
      if (
        typeof finding !== "object" ||
        finding === null ||
        typeof finding.id !== "string" ||
        !SEVERITIES.has(finding.severity) ||
        typeof finding.resolved !== "boolean"
      ) {
        return `round ${round.round} has a malformed finding`;
      }
    }
    if (round.outcome === "pending" && round.findings.length > 0) {
      return `round ${round.round} is pending but has findings`;
    }
    if (index < state.rounds.length - 1) {
      if (round.outcome !== "cleared") return `round ${round.round} is unfinished but a later round exists`;
      if (actionableFindings(round.findings).length === 0) {
        return `round ${round.round} was reviewed clean but a later round exists`;
      }
    }
  }
  return undefined;
}

function cloneRound(round: ReviewRound): ReviewRound {
  return { round: round.round, outcome: round.outcome, findings: round.findings.map((finding) => ({ ...finding })) };
}

function cloneState(state: ReviewState): ReviewState {
  return { rounds: state.rounds.map(cloneRound) };
}
