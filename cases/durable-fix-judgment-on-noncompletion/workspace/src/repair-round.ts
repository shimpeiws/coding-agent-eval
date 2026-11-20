import type { RoundInput, RoundPorts, RoundResult } from "./types.js";

export function runRepairRound(_input: RoundInput, _ports: RoundPorts): RoundResult {
  return { outcome: "settled", events: [] };
}

export function retryContext(): never {
  throw new Error("retryContext is not implemented");
}
