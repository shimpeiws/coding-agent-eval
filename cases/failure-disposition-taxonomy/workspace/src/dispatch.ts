import type { Executor, Operation, OperationResult, Policy } from "./types.js";

/** Implement the failure-disposition contract in TASK.md. */
export function runPlan(
  _operations: readonly Operation[],
  _executor: Executor,
  _policy: Policy,
): OperationResult[] {
  throw new Error("not implemented");
}
