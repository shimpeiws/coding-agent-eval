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
 * Single-defect control: an expected signal that has never been observed
 * counts as satisfied, so an empty feed reads as green. Everything else
 * follows the contract. Intended to fail INV-1 only.
 */
export function converge(options: ConvergeOptions): ConvergeResult {
  const expected = new Set(options.expect.signals);
  const settle = Math.max(0, Math.floor(options.settleTicks));
  const maxTicks = Math.max(0, Math.floor(options.maxTicks));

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
      // The defect: an unobserved name counts as satisfied instead of
      // keeping the gate pending.
      if (winner !== undefined && winner.verdict !== "success") {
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
