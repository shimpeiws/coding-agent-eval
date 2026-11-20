import type { Clock, Executor, LifecycleReport, Policy, Receipt, StopReason } from "./types.js";

export function runLifecycle(policy: Policy, clock: Clock, executor: Executor): LifecycleReport {
  const epoch = clock.now();
  const expires = epoch + policy.lifecycleMs;
  // Immutable recursive fold: derive spend from the receipt ledger rather
  // than updating a spend counter while executing a mutable attempt loop.
  const next = (count: number, ledger: ReadonlyMap<string, Receipt>): LifecycleReport => {
    const entries = [...ledger.values()];
    const spent = entries.reduce((sum, receipt) => sum + receipt.units, 0);
    const end = (reason: StopReason, attempts: number = count): LifecycleReport => ({
      status: reason === "success" ? "succeeded" : "stopped", reason, attempts,
      elapsedMs: clock.now() - epoch, spentUnits: spent,
      chargedReceipts: entries.map((receipt) => ({ ...receipt })),
    });
    if (clock.now() >= expires) return end("time-budget");
    if (count === policy.maxAttempts) return end("attempt-limit");
    const slot = policy.tiers[Math.min(count, policy.tiers.length - 1)]!;
    if (slot.reserveUnits + spent > policy.budgetUnits) return end("cost-budget");
    const context = { attempt: count + 1, tier: slot.name,
      deadlineMs: Math.min(expires, clock.now() + policy.attemptMs), reserveUnits: slot.reserveUnits };
    const prepared = executor.prepare(context);
    if (clock.now() >= context.deadlineMs) return next(count + 1, ledger);
    if (prepared.kind === "fatal") return end("fatal", count + 1);
    if (prepared.kind === "retryable") return next(count + 1, ledger);
    const outcome = executor.run(context);
    const updated = new Map(ledger);
    for (const receipt of outcome.receipts) if (!updated.has(receipt.id)) updated.set(receipt.id, { ...receipt });
    const billed = [...updated.values()].reduce((sum, receipt) => sum + receipt.units, 0);
    if (clock.now() >= context.deadlineMs || outcome.kind === "retryable" || outcome.kind === "timeout") {
      return next(count + 1, updated);
    }
    return { status: outcome.kind === "success" ? "succeeded" : "stopped",
      reason: outcome.kind === "success" ? "success" : "fatal", attempts: count + 1,
      elapsedMs: clock.now() - epoch, spentUnits: billed,
      chargedReceipts: [...updated.values()].map((receipt) => ({ ...receipt })) };
  };
  return next(0, new Map());
}
