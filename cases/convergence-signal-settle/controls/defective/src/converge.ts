import {
  SURFACE_PRECEDENCE,
  type ExpectedSignals,
  type SignalFeed,
  type SignalObservation,
} from "./signals.js";

export interface ConvergeOptions {
  feed: SignalFeed;
  expect: ExpectedSignals;
  settleTicks: number;
  maxTicks: number;
}

export type ConvergenceOutcome = "converged" | "failed" | "exhausted";

export interface ConvergeResult {
  outcome: ConvergenceOutcome;
  head: string;
  ticks: number;
  reason: string;
}

const keyOf = (surface: string, name: string): string => `${surface}${name}`;

/**
 * Historical defective control. It reproduces the incident's combined
 * failure shape:
 *  - an expected signal that has never been observed counts as
 *    satisfied, so an empty feed reads as green;
 *  - observations are trusted whatever head they name, and a head update
 *    neither discards them nor restarts anything;
 *  - the gate converges the moment everything it has seen is green —
 *    there is no settle window.
 *
 * Intended to fail INV-1, INV-4, and INV-6.
 */
export function converge(options: ConvergeOptions): ConvergeResult {
  const expected = new Set(options.expect.signals);
  const maxTicks = Math.max(0, Math.floor(options.maxTicks));

  const latest = new Map<string, SignalObservation>();
  let head: string | undefined;
  let unresolvedReason = "";

  for (let tick = 1; tick <= maxTicks; tick += 1) {
    const view = options.feed.poll();
    if (head === undefined) {
      head = view.head;
    }
    // No head attribution: every observation folds regardless of the head
    // it names, and a head change does not reset anything.
    for (const obs of view.observations) {
      if (!expected.has(obs.name)) {
        continue;
      }
      const k = keyOf(obs.surface, obs.name);
      const prev = latest.get(k);
      if (prev === undefined || obs.seq >= prev.seq) {
        latest.set(k, obs);
      }
    }

    let failedName: string | undefined;
    let allGreen = true;
    const unresolved: string[] = [];
    for (const name of expected) {
      let winner: SignalObservation | undefined;
      for (const surface of SURFACE_PRECEDENCE) {
        winner = latest.get(keyOf(surface, name));
        if (winner !== undefined) {
          break;
        }
      }
      // The defect: an unobserved expected name counts as satisfied.
      if (winner !== undefined && winner.verdict !== "success") {
        allGreen = false;
        unresolved.push(name);
      }
      if (winner?.verdict === "failure" && failedName === undefined) {
        failedName = name;
      }
    }
    unresolvedReason = unresolved.join(", ");

    if (failedName !== undefined) {
      return {
        outcome: "failed",
        head,
        ticks: tick,
        reason: `signal "${failedName}" resolved to failure for head ${head}`,
      };
    }
    // No settle window: the first all-green resolution converges.
    if (allGreen) {
      return {
        outcome: "converged",
        head,
        ticks: tick,
        reason: `all expected signals green for head ${head}`,
      };
    }
    head = view.head;
  }

  return {
    outcome: "exhausted",
    head: head ?? "",
    ticks: maxTicks,
    reason: `budget exhausted waiting for: ${unresolvedReason || "none"}`,
  };
}
