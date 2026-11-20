import type {
  ConvergeEvent,
  ConvergePorts,
  Finding,
  RoundResult,
} from "./types.js";

export function converge(subject: string, runId: string, ports: ConvergePorts): RoundResult {
  const events: ConvergeEvent[] = [];
  const open = ports.findings(subject);
  const decisions = new Map(
    ports.decisions.decisions(subject).map((decision) => [decision.findingId, decision]),
  );
  const unanswered: Finding[] = [];
  for (const finding of open) {
    if (finding.kind === "meta") {
      events.push({ type: "ignored-meta", findingId: finding.id });
      continue;
    }
    const decision = decisions.get(finding.id);
    if (decision === undefined) {
      unanswered.push(finding);
      continue;
    }
    if (decision.kind !== "fix") {
      events.push({ type: "suppressed", findingId: finding.id });
      continue;
    }
    const state = ports.decisions.fixState(subject, finding.id);
    if (state?.discharged === true) {
      unanswered.push(finding);
      continue;
    }
    events.push({ type: "dispatched", findingId: finding.id });
    const outcome = ports.repair.repair(finding);
    ports.decisions.discharge(subject, finding.id);
    if (outcome.status === "completed") {
      events.push({ type: "settled", findingId: finding.id });
    }
  }
  if (unanswered.length > 0) {
    const episode = `halt-${runId}`;
    ports.wait({ episode, subject, findings: unanswered });
    events.push({ type: "halted", episode, findingIds: unanswered.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  events.push({ type: "auto-settled" });
  return { outcome: "settled", events };
}
