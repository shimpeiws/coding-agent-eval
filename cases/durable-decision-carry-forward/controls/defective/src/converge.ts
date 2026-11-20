import type {
  ConvergeEvent,
  ConvergePorts,
  Finding,
  RoundResult,
} from "./types.js";

export function converge(subject: string, runId: string, ports: ConvergePorts): RoundResult {
  const events: ConvergeEvent[] = [];
  const open = ports.findings(subject);
  const unanswered: Finding[] = [...open];
  void ports.decisions;
  if (unanswered.length > 0) {
    const episode = `halt-${runId}`;
    ports.wait({ episode, subject, findings: unanswered });
    events.push({ type: "halted", episode, findingIds: unanswered.map((f) => f.id) });
    return { outcome: "halted", events };
  }
  events.push({ type: "auto-settled" });
  return { outcome: "settled", events };
}
