import type {
  Disposition,
  Executor,
  FailureKind,
  Operation,
  OperationResult,
  Policy,
  RetryContext,
} from "./types.js";

const RETRYABLE: ReadonlySet<FailureKind> = new Set(["transport", "deadline", "unrecognized"]);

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
  let lastKind: FailureKind | undefined;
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
    const kind = outcome.failure.kind;
    lastKind = kind;
    if (context?.degraded === true) {
      return { outcome: "terminal", attempts, reason: kind, detail: outcome.failure.detail };
    }
    if (!RETRYABLE.has(kind)) {
      if (
        kind === "bound" &&
        policy.allowDegraded &&
        operation.mode === "inspect" &&
        attempts < policy.maxAttempts
      ) {
        context = { attempt: attempts + 1, lastFailure: kind, degraded: true };
        continue;
      }
      return { outcome: "terminal", attempts, reason: kind, detail: outcome.failure.detail };
    }
    context = undefined;
  }
  return {
    outcome: "exhausted",
    attempts,
    lastKind: lastKind!,
    detail: "attempt budget consumed by transient failures",
  };
}
