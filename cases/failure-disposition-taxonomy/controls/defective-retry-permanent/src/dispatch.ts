import type {
  Disposition,
  Executor,
  Operation,
  OperationResult,
  Policy,
  RetryContext,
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
  let context: RetryContext | undefined;
  while (attempts < policy.maxAttempts) {
    attempts += 1;
    const outcome = executor.attempt(operation, context);
    if (outcome.status === "ok") {
      if (context?.degraded === true) {
        return {
          outcome: "degraded",
          value: outcome.value,
          attempts,
          coverage: "partial",
          note: `reduced coverage after bound refusal of ${operation.id}`,
        };
      }
      return { outcome: "succeeded", value: outcome.value, attempts };
    }
    context = { attempt: attempts + 1, lastFailure: outcome.failure.kind };
  }
  return {
    outcome: "exhausted",
    attempts,
    lastKind: context!.lastFailure,
    detail: "attempt budget consumed",
  };
}
