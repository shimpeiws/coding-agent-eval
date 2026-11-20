import type { Finding, NonCompletedStatus, RoundInput, RoundPorts, RoundResult, RetryContext } from "./types.js";

const scopeNote = "Reduce scope: change only what the findings require; skip opportunistic refactors and run only relevant checks.";

interface PendingWrite {
  id: string;
  status: "completed" | NonCompletedStatus;
  reason: string;
}

export function runRepairRound(input: RoundInput, ports: RoundPorts): RoundResult {
  const events: RoundResult["events"] = [];
  const waits: Finding[] = [];
  const writes: PendingWrite[] = [];
  let armed = false;
  let exhausted = false;
  for (const finding of input.findings) {
    if (finding.classification === "meta" || finding.head !== input.head) {
      events.push({ type: "ignored", findingId: finding.id });
      continue;
    }
    const decision = ports.ledger.judgment(finding.id);
    if (!decision) { waits.push(finding); continue; }
    if (decision.kind !== "fix") { events.push({ type: "suppressed", findingId: finding.id }); continue; }
    if (ports.ledger.isDischarged(finding.id)) { waits.push(finding); continue; }
    const saved = ports.ledger.retry(finding.id);
    if ((saved?.attempts ?? 0) >= input.retryLimit) {
      exhausted = true;
      events.push({ type: "budget-exhausted", findingId: finding.id });
      continue;
    }
    const context = saved === undefined ? undefined : retryContext(saved.attempts, saved.lastStatus, saved.explanation);
    events.push({ type: "dispatched", findingId: finding.id, ...(context ? { context } : {}) });
    const result = ports.repair.repair({ ...finding }, context);
    writes.push({ id: finding.id, status: result.status, reason: result.reason });
    if (result.status === "completed") {
      events.push({ type: "completed", findingId: finding.id });
    } else {
      armed = true;
      events.push({ type: "armed", findingId: finding.id, status: result.status });
    }
  }
  for (const write of writes) {
    if (write.status === "completed") ports.ledger.complete(write.id);
    else ports.ledger.recordAttempt(write.id, write.status, write.reason);
  }
  if (waits.length) {
    const copy = waits.map((f) => ({ ...f }));
    ports.wait({ subject: input.subject, runId: input.runId, findings: copy });
    events.push({ type: "halted", findingIds: copy.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  return { outcome: exhausted ? "budget-exhausted" : armed ? "armed" : "settled", events };
}

export function retryContext(attempts: number, status: NonCompletedStatus, explanation: string): RetryContext {
  const isDeadline = status === "timed_out" && explanation.includes("deadline_exceeded");
  return { attempts, lastStatus: status, explanation, ...(isDeadline ? { guidance: scopeNote } : {}) };
}
