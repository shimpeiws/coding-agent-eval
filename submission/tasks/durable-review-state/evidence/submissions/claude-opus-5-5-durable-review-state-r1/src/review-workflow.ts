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

  // The durable document is always consulted, even when the caller supplies a
  // known state, so an unreadable document is never mistaken for a clean run.
  const durable = store.read();
  if (durable.status === "unreadable") {
    return {
      terminal: false,
      reason: "durable review state is unreadable; retry once the document is readable",
      state: state !== undefined && isValidState(state) ? cloneState(state) : { rounds: [] },
    };
  }

  // The durable document is the last valid durable state; a caller-supplied
  // state is only used when nothing has been persisted yet.
  const source = durable.status === "ok" ? durable.state : (state ?? { rounds: [] });
  if (!isValidState(source)) {
    return {
      terminal: false,
      reason: "review state is malformed; refusing to resume from it",
      state: cloneState(source),
    };
  }
  const working = cloneState(source);

  /** Commit `working` at `boundary`, after giving the interrupt hook a chance to abort. */
  const commit = (boundary: TransitionBoundary, round: ReviewRound, outcome: RoundOutcome): void => {
    interrupt?.(boundary, round.round);
    round.outcome = outcome;
    if (!dryRun) store.save(cloneState(working));
  };

  const result = (terminal: boolean, reason: string): AdvanceResult => ({
    terminal,
    reason,
    state: cloneState(working),
  });

  for (;;) {
    let current = working.rounds.at(-1);

    if (current === undefined || current.outcome === "cleared") {
      if (current !== undefined && actionableFindings(current.findings).length === 0) {
        return result(true, `round ${current.round} was reviewed without actionable findings`);
      }
      const next = (current?.round ?? 0) + 1;
      if (next > maxRounds) {
        return result(false, `round limit of ${maxRounds} reached with findings still being remediated`);
      }
      current = { round: next, outcome: "pending", findings: [] };
      // The round is only appended once the plan boundary has been passed, so
      // an interrupted plan leaves no trace in the returned state either.
      interrupt?.("plan", next);
      working.rounds.push(current);
      if (!dryRun) store.save(cloneState(working));
      continue;
    }

    const round = current;
    switch (round.outcome) {
      case "pending": {
        const findings = steps.review(round.round);
        if (!isValidFindings(findings)) {
          return result(false, `round ${round.round} review produced malformed findings`);
        }
        interrupt?.("review", round.round);
        round.findings = findings.map((finding) => ({ ...finding }));
        round.outcome = "findings";
        if (!dryRun) store.save(cloneState(working));
        break;
      }
      case "findings": {
        const actionable = actionableFindings(round.findings);
        if (actionable.length === 0) {
          commit("adopt", round, "cleared");
          break;
        }
        const outcome = steps.fix(round.round, actionable.map((finding) => ({ ...finding })));
        const resolved = new Set(outcome.resolved);
        const unresolved = actionable.filter((finding) => !resolved.has(finding.id));
        if (!outcome.ok || unresolved.length > 0) {
          const detail = outcome.ok ? `left ${unresolved.map((finding) => finding.id).join(", ")} unresolved` : "failed";
          return result(false, `round ${round.round} fix ${detail}; the fix will be retried`);
        }
        commit("dispatch", round, "fixing");
        break;
      }
      case "fixing": {
        const actionable = actionableFindings(round.findings);
        if (!steps.verify(round.round, actionable.map((finding) => ({ ...finding })))) {
          return result(false, `round ${round.round} fix failed verification; verification will be retried`);
        }
        commit("verify", round, "verified");
        break;
      }
      case "verified":
        commit("adopt", round, "cleared");
        break;
    }
  }
}

const OUTCOMES: readonly RoundOutcome[] = ["pending", "findings", "fixing", "verified", "cleared"];
const SEVERITIES: readonly ReviewFinding["severity"][] = ["critical", "major", "minor"];

function isValidFindings(findings: unknown): findings is ReviewFinding[] {
  return (
    Array.isArray(findings) &&
    findings.every(
      (finding: unknown) =>
        typeof finding === "object" &&
        finding !== null &&
        typeof (finding as ReviewFinding).id === "string" &&
        SEVERITIES.includes((finding as ReviewFinding).severity) &&
        typeof (finding as ReviewFinding).resolved === "boolean",
    )
  );
}

/**
 * Whether `state` is a coherent durable state: rounds are numbered 1..n in
 * order, and only the last round may be unfinished.
 */
function isValidState(state: unknown): state is ReviewState {
  if (typeof state !== "object" || state === null) return false;
  const rounds = (state as { rounds?: unknown }).rounds;
  if (!Array.isArray(rounds)) return false;
  return rounds.every((round: unknown, index) => {
    if (typeof round !== "object" || round === null) return false;
    const { round: number, outcome, findings } = round as ReviewRound;
    if (number !== index + 1 || !OUTCOMES.includes(outcome) || !isValidFindings(findings)) return false;
    return outcome === "cleared" || index === rounds.length - 1;
  });
}

function cloneState(state: ReviewState): ReviewState {
  return structuredClone(state);
}
