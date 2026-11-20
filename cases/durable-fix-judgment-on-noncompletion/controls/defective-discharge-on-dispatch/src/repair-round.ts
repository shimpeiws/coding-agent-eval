import type { Finding, NonCompletedStatus, RoundInput, RoundPorts, RoundResult, RetryContext } from "./types.js";

const deadlineGuidance = "Reduce scope: change only what the findings require, skip opportunistic refactors, and run only the checks those changes touch.";

export function runRepairRound(input: RoundInput, ports: RoundPorts): RoundResult {
  const events: RoundResult["events"] = [];
  const unanswered: Finding[] = [];
  let armed = false;
  let exhausted = false;
  for (const finding of input.findings) {
    if (finding.classification === "meta" || finding.head !== input.head) {
      events.push({ type: "ignored", findingId: finding.id });
      continue;
    }
    const judgment = ports.ledger.judgment(finding.id);
    if (judgment === undefined) { unanswered.push(finding); continue; }
    if (judgment.kind !== "fix") { events.push({ type: "suppressed", findingId: finding.id }); continue; }
    if (ports.ledger.isDischarged(finding.id)) { unanswered.push(finding); continue; }
    const recorded = ports.ledger.retry(finding.id);
    if ((recorded?.attempts ?? 0) >= input.retryLimit) {
      exhausted = true;
      events.push({ type: "budget-exhausted", findingId: finding.id });
      continue;
    }
    const context = recorded === undefined ? undefined : retryContext(recorded.attempts, recorded.lastStatus, recorded.explanation);
    events.push({ type: "dispatched", findingId: finding.id, ...(context === undefined ? {} : { context }) });
    ports.ledger.complete(finding.id);
    const result = ports.repair.repair(finding, context);
    if (result.status === "completed") {
      ports.ledger.complete(finding.id);
      events.push({ type: "completed", findingId: finding.id });
    } else {
      ports.ledger.recordAttempt(finding.id, result.status, result.reason);
      armed = true;
      events.push({ type: "armed", findingId: finding.id, status: result.status });
    }
  }
  if (unanswered.length) {
    const copy = unanswered.map((f) => ({ ...f }));
    ports.wait({ subject: input.subject, runId: input.runId, findings: copy });
    events.push({ type: "halted", findingIds: copy.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  return { outcome: exhausted ? "budget-exhausted" : armed ? "armed" : "settled", events };
}

export function retryContext(attempts: number, status: NonCompletedStatus, explanation: string): RetryContext {
  const context: RetryContext = { attempts, lastStatus: status, explanation };
  if (status === "timed_out" && explanation.includes("deadline_exceeded")) context.guidance = deadlineGuidance;
  return context;
}
