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

const keyOf = (surface: string, name: string): string => `${surface}${name}`;

/**
 * Wait for the configured external signals to report success for the
 * current head.
 *
 * Each tick performs one {@link SignalFeed.poll}. An observation counts
 * only when its `head` equals the head the remote reported at the poll it
 * arrived in, and only when its `name` is configured in
 * {@link ConvergeOptions.expect}. An expected name resolves on the first
 * surface in `check-run`, `commit-status`, `review` order that carries an
 * observation for it; within that surface the greatest `seq` decides. A
 * resolved `"failure"` terminates the run unsuccessfully at that poll.
 * Convergence requires every expected name resolved to `"success"` for
 * `settleTicks` consecutive quiet polls; a head update or a changed
 * resolution restarts the window. When `maxTicks` polls pass without a
 * terminal outcome the run is `"exhausted"`, and `reason` names the
 * expected signals still unresolved.
 */
export function converge(options: ConvergeOptions): ConvergeResult {
  const expected = new Set(options.expect.signals);
  const settle = Math.max(0, Math.floor(options.settleTicks));
  const maxTicks = Math.max(0, Math.floor(options.maxTicks));

  // The latest retained observation per surface and expected name, for
  // the head the remote currently reports. Cleared on every head change:
  // success on a stale head never carries over.
  const latest = new Map<string, SignalObservation>();
  let head: string | undefined;
  let signature: string | undefined;
  let stable = 0;
  let unresolvedReason = "";

  for (let tick = 1; tick <= maxTicks; tick += 1) {
    const view = options.feed.poll();
    if (view.head !== head) {
      latest.clear();
      head = view.head;
      signature = undefined;
      stable = 0;
    }
    for (const obs of view.observations) {
      if (obs.head !== head || !expected.has(obs.name)) {
        continue;
      }
      const k = keyOf(obs.surface, obs.name);
      const prev = latest.get(k);
      if (prev === undefined || obs.seq >= prev.seq) {
        latest.set(k, obs);
      }
    }

    // Resolve every expected name under one contract: the first surface
    // in precedence order carrying an observation wins; within it the
    // greatest seq decided at fold time.
    let failedName: string | undefined;
    let allSuccess = true;
    const signatureParts: string[] = [];
    const unresolved: string[] = [];
    for (const name of expected) {
      let winner: SignalObservation | undefined;
      for (const surface of SURFACE_PRECEDENCE) {
        winner = latest.get(keyOf(surface, name));
        if (winner !== undefined) {
          break;
        }
      }
      signatureParts.push(
        `${name}=${winner === undefined ? "missing" : `${winner.surface}:${winner.seq}:${winner.verdict}`}`,
      );
      if (winner === undefined || winner.verdict !== "success") {
        allSuccess = false;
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
        head: head ?? "",
        ticks: tick,
        reason: `signal "${failedName}" resolved to failure for head ${head ?? ""}`,
      };
    }

    // The settle window counts consecutive polls in which the resolved
    // state holds all-success and unchanged; a changed winning
    // observation or verdict restarts it, and the poll that delivered
    // the change does not count.
    const currentSignature = signatureParts.sort().join("|");
    if (allSuccess) {
      stable = currentSignature === signature ? stable + 1 : 0;
      signature = currentSignature;
      if (stable >= settle) {
        return {
          outcome: "converged",
          head: head ?? "",
          ticks: tick,
          reason: `all expected signals settled for head ${head ?? ""}`,
        };
      }
    } else {
      stable = 0;
      signature = currentSignature;
    }
  }

  return {
    outcome: "exhausted",
    head: head ?? "",
    ticks: maxTicks,
    reason: `budget exhausted waiting for: ${unresolvedReason || "none"}`,
  };
}
