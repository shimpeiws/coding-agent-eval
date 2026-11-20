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
  policy: Policy,
): OperationResult[] {
  return operations.map((operation) => ({
    id: operation.id,
    disposition: runOperation(operation, executor, policy),
  }));
}

function runOperation(operation: Operation, executor: Executor, policy: Policy): Disposition {
  let attempts = 0;
  while (attempts < policy.maxAttempts) {
    attempts += 1;
    const outcome = executor.attempt(operation);
    if (outcome.status === "ok") {
      return { outcome: "succeeded", value: outcome.value, attempts };
    }
  }
  return { outcome: "terminal", attempts, reason: "unrecognized", detail: "attempts failed" };
}
