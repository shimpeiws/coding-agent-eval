import type { GateDecision, GateInput } from "./types.js";

/**
 * The real review-processing path. Starter state: not implemented — see the
 * task statement for the record-interpretation contract this path shares
 * with the simulated path.
 */
export function evaluateReal(_input: GateInput): GateDecision {
  throw new Error("evaluateReal is not implemented — this is the case task");
}

/**
 * The simulated review-processing path used by tests and dry runs. It must
 * interpret the same record contract as `evaluateReal`; equal inputs must
 * yield equal decisions on both paths.
 */
export function evaluateSimulated(_input: GateInput): GateDecision {
  throw new Error("evaluateSimulated is not implemented — this is the case task");
}
