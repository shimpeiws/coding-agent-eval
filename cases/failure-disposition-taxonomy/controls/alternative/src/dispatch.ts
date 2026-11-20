import type {
  Disposition,
  Executor,
  FailureKind,
  Operation,
  OperationResult,
  Policy,
  RetryContext,
} from "./types.js";

type FailureClass = "transient" | "permanent";

const CLASS_OF: Record<FailureKind, FailureClass> = {
  transport: "transient",
  deadline: "transient",
  unrecognized: "transient",
  bound: "permanent",
  missing: "permanent",
  rejected: "permanent",
};

export function runPlan(
  operations: readonly Operation[],
  executor: Executor,
  policy: Policy,
): OperationResult[] {
  return operations.map((operation) => ({
    id: operation.id,
    disposition: settle(operation, executor, policy, 0, undefined, undefined),
  }));
}

function settle(
  operation: Operation,
  executor: Executor,
  policy: Policy,
  attempts: number,
  context: RetryContext | undefined,
  lastFailure: { kind: FailureKind; detail: string } | undefined,
): Disposition {
  if (attempts >= policy.maxAttempts) {
    const last = lastFailure!;
    return { outcome: "exhausted", attempts, lastKind: last.kind, detail: last.detail };
  }
  const now = attempts + 1;
  const outcome = executor.attempt(operation, context);
  if (outcome.status === "ok") {
    if (context?.degraded === true) {
      return {
        outcome: "degraded",
        value: outcome.value,
        attempts: now,
        coverage: "partial",
        note: "partial coverage recorded from the degraded attempt",
      };
    }
    return { outcome: "succeeded", value: outcome.value, attempts: now };
  }
  const failure = outcome.failure;
  if (context?.degraded === true) {
    return { outcome: "terminal", attempts: now, reason: failure.kind, detail: failure.detail };
  }
  if (CLASS_OF[failure.kind] === "permanent") {
    const degradable =
      failure.kind === "bound" && policy.allowDegraded && operation.mode === "inspect";
    if (degradable && now < policy.maxAttempts) {
      return settle(operation, executor, policy, now, {
        attempt: now + 1,
        lastFailure: failure.kind,
        degraded: true,
      }, failure);
    }
    return { outcome: "terminal", attempts: now, reason: failure.kind, detail: failure.detail };
  }
  return settle(operation, executor, policy, now, {
    attempt: now + 1,
    lastFailure: failure.kind,
  }, failure);
}
