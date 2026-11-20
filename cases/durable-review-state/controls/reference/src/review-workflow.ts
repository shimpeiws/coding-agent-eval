import type { ReviewFinding, ReviewRound, ReviewState, ReviewStateStore } from "./review.js";

/**
 * A transition boundary inside the review/fix loop. The workflow invokes the
 * caller-provided {@link AdvanceOptions.interrupt} hook at each boundary,
 * immediately before the boundary's durable commit.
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
 * The steps are supplied by the caller so a run can be made deterministic and
 * their executions can be observed.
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
 * Advance the review/fix loop, persisting progress through `options.store`.
 *
 * Each boundary commits only after the work it represents has finished: the
 * findings commit follows review, the `"fixing"` commit follows dispatch, the
 * `"verified"` commit follows a successful verification, and `"cleared"` is
 * committed only at adoption. A dry run performs the same computation but
 * commits nothing.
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

  const persist = (): void => {
    if (!options.dryRun) options.store.save({ rounds: cloneRounds(rounds) });
  };
  const hook = (boundary: TransitionBoundary, round: number): void => {
    options.interrupt?.(boundary, round);
  };

  if (isTerminal(rounds)) {
    return { terminal: true, reason: "already terminal", state: { rounds: cloneRounds(rounds) } };
  }

  for (let planned = 0; planned < maxRounds; planned += 1) {
    let target = rounds[rounds.length - 1];
    let number: number;

    if (target === undefined || target.outcome === "cleared") {
      number = rounds.length + 1;
      const created: ReviewRound = { round: number, outcome: "pending", findings: [] };
      hook("plan", number);
      rounds.push(created);
      persist();
      target = created;
    } else {
      number = target.round;
    }

    let outcome = target.outcome;
    let findings = target.findings;

    if (outcome === "pending") {
      findings = options.steps.review(number).map((finding) => ({ ...finding }));
      hook("review", number);
      target.outcome = "findings";
      target.findings = findings.map((finding) => ({ ...finding }));
      persist();
      outcome = "findings";
      if (findings.length === 0) {
        hook("adopt", number);
        target.outcome = "cleared";
        target.findings = [];
        persist();
        return { terminal: true, reason: "review found nothing", state: { rounds: cloneRounds(rounds) } };
      }
    }

    if (outcome === "findings") {
      options.steps.fix(number, findings);
      hook("dispatch", number);
      target.outcome = "fixing";
      target.findings = findings.map((finding) => ({ ...finding }));
      persist();
      outcome = "fixing";
    }

    if (outcome === "fixing") {
      const verified = options.steps.verify(number, findings);
      if (!verified) {
        return { terminal: false, reason: "verification failed", state: { rounds: cloneRounds(rounds) } };
      }
      hook("verify", number);
      target.outcome = "verified";
      persist();
      outcome = "verified";
    }

    if (outcome === "verified") {
      hook("adopt", number);
      target.outcome = "cleared";
      target.findings = findings.map((finding) => ({ ...finding, resolved: true }));
      persist();
      continue;
    }

    return { terminal: false, reason: `unexpected round outcome: ${outcome}`, state: { rounds: cloneRounds(rounds) } };
  }

  return { terminal: false, reason: "round bound reached", state: { rounds: cloneRounds(rounds) } };
}
