import type { Clock, Executor, LifecycleReport, Policy, Receipt, StopReason } from "./types.js";

export function runLifecycle(policy: Policy, clock: Clock, executor: Executor): LifecycleReport {
  const startedAt = clock.now();
  let attempts = 0;
  let spentUnits = 0;
  const seen = new Set<string>();
  const chargedReceipts: Receipt[] = [];
  const finish = (reason: StopReason): LifecycleReport => ({
    status: reason === "success" ? "succeeded" : "stopped", reason, attempts,
    elapsedMs: clock.now() - startedAt, spentUnits,
    chargedReceipts: chargedReceipts.map((receipt) => ({ ...receipt })),
  });
  while (true) {
    const lifecycleDeadline = startedAt + policy.lifecycleMs;
    if (clock.now() >= lifecycleDeadline) return finish("time-budget");
    if (attempts >= policy.maxAttempts) return finish("attempt-limit");
    const tier = policy.tiers[Math.min(attempts, policy.tiers.length - 1)]!;
    if (tier.reserveUnits > policy.budgetUnits - spentUnits) return finish("cost-budget");
    const attemptStart = clock.now();
    const deadlineMs = Math.min(lifecycleDeadline, attemptStart + policy.attemptMs);
    attempts += 1;
    const context = { attempt: attempts, tier: tier.name, deadlineMs, reserveUnits: tier.reserveUnits };
    const prepared = executor.prepare(context);
    // Preparation consumes attempt and lifecycle time, but cannot create a bill.
    if (clock.now() >= deadlineMs) continue;
    if (prepared.kind !== "ready") {
      if (prepared.kind === "fatal") return finish("fatal");
      continue;
    }
    const result = executor.run({ ...context, deadlineMs: Math.min(lifecycleDeadline, clock.now() + policy.attemptMs) });
    for (const receipt of result.receipts) {
      if (seen.has(receipt.id)) continue;
      seen.add(receipt.id);
      chargedReceipts.push({ ...receipt });
      spentUnits += receipt.units;
    }
    // A dispatched timeout may still have incurred explicit billable work.
    if (clock.now() >= deadlineMs) continue;
    if (result.kind === "success") return finish("success");
    if (result.kind === "fatal") return finish("fatal");
  }
}
