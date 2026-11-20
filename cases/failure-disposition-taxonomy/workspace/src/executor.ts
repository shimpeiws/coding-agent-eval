import type { AttemptOutcome, Executor, Operation, RetryContext } from "./types.js";

export interface RecordedCall {
  operationId: string;
  context?: RetryContext;
}

/**
 * Deterministic test double: each operation's scripted outcomes are consumed
 * in attempt order; once the script is consumed the final entry repeats.
 */
export class ScriptedExecutor implements Executor {
  readonly calls: RecordedCall[] = [];
  private readonly counts = new Map<string, number>();

  constructor(private readonly scripts: ReadonlyMap<string, readonly AttemptOutcome[]>) {}

  attempt(operation: Operation, context?: RetryContext): AttemptOutcome {
    this.calls.push(
      context === undefined
        ? { operationId: operation.id }
        : { operationId: operation.id, context },
    );
    const index = this.counts.get(operation.id) ?? 0;
    this.counts.set(operation.id, index + 1);
    const script = this.scripts.get(operation.id) ?? [];
    const outcome = script[Math.min(index, script.length - 1)];
    if (outcome === undefined) {
      throw new Error(`no scripted outcome for ${operation.id}`);
    }
    return outcome;
  }
}
