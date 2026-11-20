import type { StatusPoll, SupervisorPorts } from "./ports.js";
import {
  SESSION_EVENT_KINDS,
  type BusEvent,
  type FailureKind,
  type Job,
  type RunReport,
  type Transcript,
} from "./types.js";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Supervise the job's session on the shared bus — an explicit state
 * machine over the logical schedule with one shared failure finalizer.
 */
export function run(job: Job, ports: SupervisorPorts): RunReport {
  const { client, stream, scheduler, evidence } = ports;
  let steps = 0;

  let sessionId: string;
  try {
    sessionId = client.createSession({ jobId: job.id, prompt: job.prompt }).sessionId;
  } catch (error) {
    return {
      outcome: "failed",
      failure: "create-failed",
      steps: 0,
      ticks: scheduler.now(),
      reason: `session creation failed: ${message(error)}`,
    };
  }

  const report = (outcome: RunReport["outcome"], failure: FailureKind | undefined, reason: string): RunReport => ({
    outcome,
    ...(failure === undefined ? {} : { failure }),
    sessionId,
    steps,
    ticks: scheduler.now(),
    reason,
  });

  /** The one failure finalizer: attempt the abort and record it, whatever it does. */
  const fail = (failure: FailureKind, why: string): RunReport => {
    let result: "confirmed" | "failed" = "confirmed";
    try {
      if (!client.abortSession(sessionId).aborted) {
        result = "failed";
      }
    } catch {
      result = "failed";
    }
    evidence.record({ kind: "operation", name: "abort", session: sessionId, payload: { result } });
    return report("failed", failure, why);
  };

  const complete = (): RunReport => {
    let transcript: Transcript;
    try {
      transcript = client.fetchTranscript(sessionId);
    } catch (error) {
      return fail("transcript-failed", `transcript fetch failed: ${message(error)}`);
    }
    evidence.record({ kind: "operation", name: "transcript", session: sessionId, payload: transcript });
    return report("completed", undefined, "the session's terminal was reached and its transcript recorded");
  };

  /**
   * An event belongs to this job only when its kind is attributable and
   * every defined session reference it carries is non-empty and equals
   * this session.
   */
  const attributed = (event: BusEvent): boolean => {
    if (!(SESSION_EVENT_KINDS as readonly string[]).includes(event.kind)) {
      return false;
    }
    const values = Object.values(event.refs);
    return (
      values.length > 0 &&
      values.every((ref) => typeof ref === "string" && ref !== "" && ref === sessionId)
    );
  };

  let ready = false;
  let prompted = false;
  const subscribedAt = scheduler.now();
  const pending: StatusPoll[] = [];
  stream.subscribe();
  try {
    prompted = client.sendPrompt(sessionId, job.prompt).accepted;
  } catch (error) {
    return fail("prompt-failed", `prompt dispatch failed: ${message(error)}`);
  }
  if (!prompted) {
    return fail("prompt-failed", "the server rejected the prompt");
  }

  while (scheduler.now() < job.limits.maxTicks) {
    if (job.limits.cancelAt !== undefined && scheduler.now() >= job.limits.cancelAt) {
      return fail("cancelled", "the run was cancelled");
    }
    for (;;) {
      const signal = stream.next();
      if (signal.type === "quiet") {
        break;
      }
      if (signal.type === "ready") {
        ready = true;
        continue;
      }
      if (signal.type === "eof" || signal.type === "error") {
        return fail(
          "stream-lost",
          `the event stream ended (${signal.type}) before the session's terminal`,
        );
      }
      const event = signal.event;
      if (attributed(event)) {
        evidence.record({
          kind: "event",
          session: sessionId,
          name: event.kind,
          ...(event.payload === undefined ? {} : { payload: event.payload }),
        });
        if (event.kind === "step-finish") {
          steps += 1;
          if (steps >= job.limits.stepBudget) {
            return fail("step-budget", "the session's step budget was reached");
          }
        } else if (event.kind === "session-idle") {
          return complete();
        } else if (event.kind === "session-error") {
          return fail("session-error", "the session reported an error");
        }
      } else if (event.kind === "diagnostic" && Object.keys(event.refs).length === 0) {
        evidence.record({ kind: "diagnostic", name: event.kind });
      }
    }
    if (!ready && scheduler.now() - subscribedAt >= job.limits.connectTimeoutTicks) {
      return fail("connect-timeout", "the stream subscription did not become ready in time");
    }
    if (ready && !prompted) {
      let accepted: boolean;
      try {
        accepted = client.sendPrompt(sessionId, job.prompt).accepted;
      } catch (error) {
        return fail("prompt-failed", `prompt dispatch failed: ${message(error)}`);
      }
      if (!accepted) {
        return fail("prompt-failed", "the server rejected the prompt");
      }
      prompted = true;
    }
    if (prompted && ready) {
      pending.push(client.status());
    }
    const stillPending: StatusPoll[] = [];
    for (const poll of pending) {
      const statuses = poll.response();
      if (statuses === undefined) {
        stillPending.push(poll);
        continue;
      }
      if (statuses[sessionId] === "idle") {
        return complete();
      }
    }
    pending.length = 0;
    pending.push(...stillPending);
    scheduler.tick();
  }
  return fail("deadline", "the run exhausted its tick deadline");
}
