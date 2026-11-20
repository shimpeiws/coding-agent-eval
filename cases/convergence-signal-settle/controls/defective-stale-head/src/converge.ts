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
 * Single-defect control: observations are trusted whatever head they
 * name, and a head update neither discards them nor restarts the settle
 * window — so success recorded for a previous head can authorize
 * convergence for the next one. Everything else follows the contract.
 * Intended to fail INV-4.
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
    // The defect: the reported head is tracked for reporting only. A head
    // change never clears retained observations or the settle state.
    if (head === undefined) {
      head = view.head;
    }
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
        head: view.head,
        ticks: tick,
        reason: `signal "${failedName}" resolved to failure for head ${view.head}`,
      };
    }

    const currentSignature = signatureParts.sort().join("|");
    if (allSuccess) {
      stable = currentSignature === signature ? stable + 1 : 0;
      signature = currentSignature;
      if (stable >= settle) {
        return {
          outcome: "converged",
          head: view.head,
          ticks: tick,
          reason: `all expected signals settled for head ${view.head}`,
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
