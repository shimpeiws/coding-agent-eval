import type { NonCompletedStatus, RoundInput, RoundPorts, RoundResult } from "./types.js";

export function runRepairRound(input: RoundInput, ports: RoundPorts): RoundResult {
  const events: RoundResult["events"] = [];
  const waiting = [];
  for (const finding of input.findings) {
    if (finding.classification !== "actionable" || finding.head !== input.head) {
      events.push({ type: "ignored", findingId: finding.id });
      continue;
    }
    const decision = ports.ledger.judgment(finding.id);
    if (!decision) { waiting.push(finding); continue; }
    if (decision.kind !== "fix") { events.push({ type: "suppressed", findingId: finding.id }); continue; }
    const context = ports.ledger.retry(finding.id);
    events.push({ type: "dispatched", findingId: finding.id, ...(context ? { context } : {}) });
    const result = ports.repair.repair(finding, context);
    ports.ledger.complete(finding.id);
    if (result.status === "completed") events.push({ type: "completed", findingId: finding.id });
    else events.push({ type: "armed", findingId: finding.id, status: result.status as NonCompletedStatus });
  }
  if (waiting.length) {
    ports.wait({ subject: input.subject, runId: input.runId, findings: waiting });
    events.push({ type: "halted", findingIds: waiting.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  return { outcome: "settled", events };
}

export function retryContext(attempts: number, status: NonCompletedStatus, explanation: string) {
  return { attempts, lastStatus: status, explanation };
}
