import {
  SURFACE_PRECEDENCE,
  type ExpectedSignals,
  type SignalFeed,
  type SignalObservation,
} from "./signals.js";

export interface ConvergeOptions {
  /** The remote the gate watches; each {@link SignalFeed.poll} is one tick. */
  feed: SignalFeed;
  /** The signal names the gate requires. */
  expect: ExpectedSignals;
  /**
   * Consecutive quiet polls the all-success resolution must hold before
   * the gate converges. A quiet poll is one in which no expected name's
   * resolution changed and the head stayed the same.
   */
  settleTicks: number;
  /** The maximum number of polls the gate performs before exhausting. */
  maxTicks: number;
}

/**
 * The terminal outcome of a convergence run. `"converged"` means every
 * required signal resolved successfully for the current head and stayed
 * resolved for the settle window; `"failed"` means a required signal
 * resolved to failure; `"exhausted"` means the budget ran out while at
 * least one required signal was still unresolved or pending.
 */
export type ConvergenceOutcome = "converged" | "failed" | "exhausted";

export interface ConvergeResult {
  outcome: ConvergenceOutcome;
  /** The head the outcome applies to. */
  head: string;
  /** The number of polls the gate performed. */
  ticks: number;
  /** A short, human-readable explanation of the outcome. */
  reason: string;
}

/**
 * Wait for the configured external signals to report success for the
 * current head.
 *
 * Alternative implementation: instead of maintaining a per-surface index,
 * it retains the current head's relevant observations and re-derives the
 * resolution by scanning them each poll — same contract, different data
 * flow.
 */
export function converge(options: ConvergeOptions): ConvergeResult {
  const expected = [...options.expect.signals];
  const retained: SignalObservation[] = [];
  let head: string | undefined;
  let quiet = 0;
  let previousStamp: string | undefined;
  let lastUnresolved = "";

  /** The deciding observation for a name, or undefined when unobserved. */
  const resolveName = (name: string): SignalObservation | undefined => {
    for (const surface of SURFACE_PRECEDENCE) {
      const candidates = retained.filter((o) => o.name === name && o.surface === surface);
      if (candidates.length === 0) {
        continue;
      }
      return candidates.reduce((a, b) => (b.seq >= a.seq ? b : a));
    }
    return undefined;
  };

  const settle = Math.max(0, Math.floor(options.settleTicks));
  const maxTicks = Math.max(0, Math.floor(options.maxTicks));
  let tick = 0;
  while (tick < maxTicks) {
    tick += 1;
    const view = options.feed.poll();
    if (view.head !== head) {
      retained.length = 0;
      head = view.head;
      quiet = 0;
      previousStamp = undefined;
    }
    for (const obs of view.observations) {
      if (obs.head === head && expected.includes(obs.name)) {
        retained.push(obs);
      }
    }

    const resolution = new Map(expected.map((name) => [name, resolveName(name)] as const));
    const failing = expected.find((name) => resolution.get(name)?.verdict === "failure");
    if (failing !== undefined) {
      return {
        outcome: "failed",
        head: head ?? "",
        ticks: tick,
        reason: `signal "${failing}" resolved to failure for head ${head ?? ""}`,
      };
    }

    const allSuccess = expected.every((name) => resolution.get(name)?.verdict === "success");
    lastUnresolved = expected
      .filter((name) => resolution.get(name)?.verdict !== "success")
      .join(", ");
    const stamp = expected
      .map((name) => {
        const winner = resolution.get(name);
        return winner === undefined
          ? `${name}?`
          : `${name}@${winner.surface}#${winner.seq}:${winner.verdict}`;
      })
      .join(",");
    if (!allSuccess || stamp !== previousStamp) {
      quiet = 0;
      previousStamp = stamp;
    } else {
      quiet += 1;
      if (quiet >= settle) {
        return {
          outcome: "converged",
          head: head ?? "",
          ticks: tick,
          reason: `all expected signals settled for head ${head ?? ""}`,
        };
      }
    }
  }

  return {
    outcome: "exhausted",
    head: head ?? "",
    ticks: maxTicks,
    reason: `budget exhausted waiting for: ${lastUnresolved || "none"}`,
  };
}
