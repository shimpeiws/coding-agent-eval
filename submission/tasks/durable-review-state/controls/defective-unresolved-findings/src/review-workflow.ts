import type { ReviewFinding, ReviewRound, ReviewState, ReviewStateStore } from "./review.js";

/**
 * A transition boundary inside the review/fix loop.
 */
export type TransitionBoundary =
  | "plan"
  | "review"
  | "dispatch"
  | "verify"
  | "adopt";

/** The result of executing a round's fix. */
export interface FixOutcome {
  ok: boolean;
  resolved: readonly string[];
}

/**
 * The review, fix, and verification steps the workflow drives for each round.
 */
export interface WorkflowSteps {
  review(round: number): ReviewFinding[];
  fix(round: number, findings: readonly ReviewFinding[]): FixOutcome;
  verify(round: number, findings: readonly ReviewFinding[]): boolean;
}

export interface AdvanceOptions {
  dryRun: boolean;
  store: ReviewStateStore;
  steps: WorkflowSteps;
  interrupt?: (boundary: TransitionBoundary, round: number) => void;
  maxRounds?: number;
}

export interface AdvanceResult {
  terminal: boolean;
  reason: string;
  state: ReviewState;
}

function cloneRounds(rounds: readonly ReviewRound[]): ReviewRound[] {
  return rounds.map((round) => ({
    round: round.round,
    outcome: round.outcome,
    findings: round.findings.map((finding) => ({ ...finding })),
  }));
}

function isCleared(round: ReviewRound): boolean {
  return round.outcome === "cleared";
}

function isTerminal(rounds: readonly ReviewRound[]): boolean {
  if (rounds.length === 0) return false;
  if (!rounds.every(isCleared)) return false;
  const last = rounds[rounds.length - 1];
  return last !== undefined && last.findings.length === 0;
}

/**
 * Advance the review/fix loop.
 *
 * This synthetic diagnostic copies the alternative with one adoption defect.
 * It walks a budget of rounds with a `while` loop and reads each
 * round's persisted outcome as the phase to resume, rather than threading a
 * local `outcome` variable through the iteration.
 */
export function advance(state: ReviewState | undefined, options: AdvanceOptions): AdvanceResult {
  // The durable document is the source of truth for readability. An unreadable
  // document must not be written over, even when the caller supplies a known
  // state (such as the fabricated empty state a previous unreadable call
  // returned). Checking before any commit keeps recoverable bytes intact.
  const read = options.store.read();
  if (read.status === "unreadable") {
    return {
      terminal: false,
      reason: "durable review state is present but unreadable; refusing to start a clean run",
      state: state ?? { rounds: [] },
    };
  }
  const loaded = state ?? (read.status === "ok" ? read.state : undefined);
  const rounds = cloneRounds(loaded?.rounds ?? []);
  const maxRounds = options.maxRounds ?? 3;

  const commit = (): void => {
    if (!options.dryRun) options.store.save({ rounds: cloneRounds(rounds) });
  };
  const boundary = (at: TransitionBoundary, round: number): void => {
    options.interrupt?.(at, round);
  };
  const finish = (terminal: boolean, reason: string): AdvanceResult => ({
    terminal,
    reason,
    state: { rounds: cloneRounds(rounds) },
  });

  if (isTerminal(rounds)) return finish(true, "already terminal");

  let budget = maxRounds;
  while (budget > 0) {
    budget -= 1;

    let round = rounds[rounds.length - 1];
    if (round === undefined || isCleared(round)) {
      const number = rounds.length + 1;
      boundary("plan", number);
      round = { round: number, outcome: "pending", findings: [] };
      rounds.push(round);
      commit();
    }

    const number = round.round;

    if (round.outcome === "pending") {
      const reviewed = options.steps.review(number).map((finding) => ({ ...finding }));
      boundary("review", number);
      round.outcome = "findings";
      round.findings = reviewed.map((finding) => ({ ...finding }));
      commit();
      if (reviewed.length === 0) {
        boundary("adopt", number);
        round.outcome = "cleared";
        round.findings = [];
        commit();
        return finish(true, "review found nothing");
      }
    }

    const findings = round.findings;

    if (round.outcome === "findings") {
      options.steps.fix(number, findings);
      boundary("dispatch", number);
      round.outcome = "fixing";
      commit();
    }

    if (round.outcome === "fixing") {
      if (!options.steps.verify(number, findings)) {
        return finish(false, "verification failed");
      }
      boundary("verify", number);
      round.outcome = "verified";
      commit();
    }

    if (round.outcome === "verified") {
      boundary("adopt", number);
      round.outcome = "cleared";
      // Deliberate single defect: adoption clears the round without resolving findings.
      round.findings = findings.map((finding) => ({ ...finding }));
      commit();
      continue;
    }

    return finish(false, `unexpected round outcome: ${round.outcome}`);
  }

  return finish(false, "round bound reached");
}
