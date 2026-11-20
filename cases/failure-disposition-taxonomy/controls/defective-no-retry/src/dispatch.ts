import type {
  Disposition,
  Executor,
  Operation,
  OperationResult,
  Policy,
} from "./types.js";

export function runPlan(
  operations: readonly Operation[],
  executor: Executor,
  _policy: Policy,
): OperationResult[] {
  return operations.map((operation) => ({
    id: operation.id,
    disposition: runOperation(operation, executor),
  }));
}

function runOperation(operation: Operation, executor: Executor): Disposition {
  const outcome = executor.attempt(operation);
  if (outcome.status === "ok") {
    return { outcome: "succeeded", value: outcome.value, attempts: 1 };
  }
  return {
    outcome: "terminal",
    attempts: 1,
    reason: outcome.failure.kind,
    detail: outcome.failure.detail,
  };
}
