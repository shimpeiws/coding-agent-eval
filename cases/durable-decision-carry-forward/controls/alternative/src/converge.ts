import type {
  ConvergeEvent,
  ConvergePorts,
  Decision,
  Finding,
  RoundResult,
} from "./types.js";

export function converge(subject: string, runId: string, ports: ConvergePorts): RoundResult {
  const open = ports.findings(subject);
  const decided = ports.decisions.decisions(subject);
  const events: ConvergeEvent[] = [];
  const unanswered: Finding[] = [];
  let pending = 0;

  const handling = (finding: Finding): "ignore" | "hold" => {
    if (finding.kind === "meta") {
      events.push({ type: "ignored-meta", findingId: finding.id });
      return "ignore";
    }
    const decision: Decision | undefined = decided.find((d) => d.findingId === finding.id);
    if (decision === undefined) return "hold";
    if (decision.kind === "dismiss" || decision.kind === "accept") {
      events.push({ type: "suppressed", findingId: finding.id });
      return "ignore";
    }
    const state = ports.decisions.fixState(subject, finding.id);
    if (state?.discharged === true) return "hold";
    const hasAttempts = state !== undefined && state.attempts > 0;
    const context = hasAttempts
      ? { attempts: state.attempts, lastOutcome: state.lastOutcome }
      : undefined;
    events.push(
      context === undefined
        ? { type: "dispatched", findingId: finding.id }
        : { type: "dispatched", findingId: finding.id, context },
    );
    const outcome = ports.repair.repair(finding, context);
    if (outcome.status === "completed") {
      ports.decisions.discharge(subject, finding.id);
      events.push({ type: "settled", findingId: finding.id });
    } else {
      ports.decisions.recordAttempt(subject, finding.id, outcome.status);
      pending += 1;
      events.push({ type: "armed", findingId: finding.id, lastOutcome: outcome.status });
    }
    return "ignore";
  };

  for (const finding of open) {
    if (handling(finding) === "hold") unanswered.push(finding);
  }
  if (unanswered.length > 0) {
    const episode = `halt-${runId}`;
    ports.wait({ episode, subject, findings: unanswered });
    events.push({ type: "halted", episode, findingIds: unanswered.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  if (pending > 0) return { outcome: "armed", events };
  events.push({ type: "auto-settled" });
  return { outcome: "settled", events };
}
