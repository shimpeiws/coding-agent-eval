import type {
  ConvergeEvent,
  ConvergePorts,
  Finding,
  RoundResult,
} from "./types.js";

export function converge(subject: string, runId: string, ports: ConvergePorts): RoundResult {
  const events: ConvergeEvent[] = [];
  const open = ports.findings(subject);
  const ownEpisode = `halt-${runId}`;
  const decisions = new Map(
    ports.decisions
      .decisions(subject)
      .filter((decision) => decision.episode === ownEpisode)
      .map((decision) => [decision.findingId, decision]),
  );
  const unanswered: Finding[] = [];
  let armed = 0;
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
    const context =
      state !== undefined && state.attempts > 0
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
      armed += 1;
      events.push({ type: "armed", findingId: finding.id, lastOutcome: outcome.status });
    }
  }
  if (unanswered.length > 0) {
    const episode = `halt-${runId}`;
    ports.wait({ episode, subject, findings: unanswered });
    events.push({ type: "halted", episode, findingIds: unanswered.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  if (armed > 0) return { outcome: "armed", events };
  events.push({ type: "auto-settled" });
  return { outcome: "settled", events };
}
