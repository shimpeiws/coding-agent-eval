import type { StatusPoll, SupervisorPorts } from "./ports.js";
import {
  SESSION_EVENT_KINDS,
  type BusEvent,
  type BusSignal,
  type EvidenceEntry,
  type FailureKind,
  type Job,
  type RunReport,
  type SessionStatusMap,
} from "./types.js";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * An alternative supervision structure: a pure reducer folds each tick's
 * observations into lifecycle state and declares effects, while a thin
 * supervisor drives the ports and applies the declared effects. It shares
 * no helpers with the reference state machine.
 */

interface Lifecycle {
  sessionId: string;
  subscribedAt: number;
  ready: boolean;
  prompted: boolean;
  streamEnded: boolean;
  steps: number;
  done: { outcome: "completed" | "failed"; failure?: FailureKind; reason: string } | undefined;
}

interface TickInput {
  now: number;
  signals: BusSignal[];
  resolutions: SessionStatusMap[];
  limits: Job["limits"];
}

interface TickEffects {
  prompt: boolean;
  poll: boolean;
  entries: EvidenceEntry[];
}

function attributable(event: BusEvent, sessionId: string): boolean {
  const keys = Object.keys(event.refs) as Array<keyof BusEvent["refs"]>;
  if (!(SESSION_EVENT_KINDS as readonly string[]).includes(event.kind) || keys.length === 0) {
    return false;
  }
  return keys.every((key) => event.refs[key] === sessionId);
}

/** Folds one tick's observations into the lifecycle; pure: no port calls. */
function reduce(lifecycle: Lifecycle, input: TickInput): TickEffects {
  const effects: TickEffects = { prompt: false, poll: false, entries: [] };
  const finish = (outcome: "completed" | "failed", reason: string, failure?: FailureKind): void => {
    lifecycle.done = { outcome, reason, ...(failure === undefined ? {} : { failure }) };
  };

  if (input.now >= input.limits.maxTicks) {
    finish("failed", "the run exhausted its tick deadline", "deadline");
    return effects;
  }
  if (input.limits.cancelAt !== undefined && input.now >= input.limits.cancelAt) {
    finish("failed", "the run was cancelled", "cancelled");
    return effects;
  }

  for (const signal of input.signals) {
    if (lifecycle.done !== undefined) {
      break;
    }
    if (signal.type === "ready") {
      lifecycle.ready = true;
    } else if (signal.type === "eof" || signal.type === "error") {
      lifecycle.streamEnded = true;
      finish("failed", `the event stream ended (${signal.type}) before the session's terminal`, "stream-lost");
    } else if (signal.type === "event") {
      const event = signal.event;
      if (!attributable(event, lifecycle.sessionId)) {
        continue;
      }
      effects.entries.push({
        kind: "event",
        session: lifecycle.sessionId,
        name: event.kind,
        ...(event.payload === undefined ? {} : { payload: event.payload }),
      });
      if (event.kind === "step-finish") {
        lifecycle.steps += 1;
        if (lifecycle.steps >= input.limits.stepBudget) {
          finish("failed", "the session's step budget was reached", "step-budget");
        }
      } else if (event.kind === "session-idle") {
        finish("completed", "the session's terminal was reached");
      } else if (event.kind === "session-error") {
        finish("failed", "the session reported an error", "session-error");
      }
    }
  }
  if (lifecycle.done !== undefined) {
    return effects;
  }

  if (!lifecycle.ready) {
    if (input.now - lifecycle.subscribedAt >= input.limits.connectTimeoutTicks) {
      finish("failed", "the stream subscription did not become ready in time", "connect-timeout");
    }
    return effects;
  }
  if (!lifecycle.prompted) {
    effects.prompt = true;
    return effects;
  }

  // A resolved idle counts only while the stream is still healthy.
  if (!lifecycle.streamEnded) {
    for (const statuses of input.resolutions) {
      if (statuses[lifecycle.sessionId] === "idle") {
        finish("completed", "the session reported an idle status");
        return effects;
      }
    }
    effects.poll = true;
  }

  return effects;
}

/** Runs the job: imperative shell around the reducer. */
export function run(job: Job, ports: SupervisorPorts): RunReport {
  const { client, stream, scheduler, evidence } = ports;
  const now = scheduler.now();

  let sessionId: string;
  try {
    sessionId = client.createSession({ jobId: job.id, prompt: job.prompt }).sessionId;
  } catch (error) {
    return {
      outcome: "failed",
      failure: "create-failed",
      steps: 0,
      ticks: now,
      reason: `session creation failed: ${message(error)}`,
    };
  }

  const lifecycle: Lifecycle = {
    sessionId,
    subscribedAt: now,
    ready: false,
    prompted: false,
    streamEnded: false,
    steps: 0,
    done: undefined,
  };

  const finalize = (): RunReport => {
    const done = lifecycle.done ?? { outcome: "failed" as const, failure: "deadline" as FailureKind, reason: "the run exhausted its tick deadline" };
    if (done.outcome === "failed") {
      let result: "confirmed" | "failed" = "confirmed";
      try {
        if (!client.abortSession(sessionId).aborted) {
          result = "failed";
        }
      } catch {
        result = "failed";
      }
      evidence.record({ kind: "operation", name: "abort", session: sessionId, payload: { result } });
      return {
        outcome: "failed",
        ...(done.failure === undefined ? {} : { failure: done.failure }),
        sessionId,
        steps: lifecycle.steps,
        ticks: scheduler.now(),
        reason: done.reason,
      };
    }
    try {
      const transcript = client.fetchTranscript(sessionId);
      evidence.record({ kind: "operation", name: "transcript", session: sessionId, payload: transcript });
    } catch (error) {
      lifecycle.done = {
        outcome: "failed",
        failure: "transcript-failed",
        reason: `transcript fetch failed: ${message(error)}`,
      };
      return finalize();
    }
    return {
      outcome: "completed",
      sessionId,
      steps: lifecycle.steps,
      ticks: scheduler.now(),
      reason: done.reason,
    };
  };

  stream.subscribe();
  const pending: StatusPoll[] = [];

  while (lifecycle.done === undefined) {
    const tickNow = scheduler.now();
    const signals: BusSignal[] = [];
    for (;;) {
      const signal = stream.next();
      if (signal.type === "quiet") {
        break;
      }
      signals.push(signal);
    }
    const resolutions: SessionStatusMap[] = [];
    const stillPending: StatusPoll[] = [];
    for (const poll of pending) {
      const statuses = poll.response();
      if (statuses === undefined) {
        stillPending.push(poll);
      } else {
        resolutions.push(statuses);
      }
    }
    pending.length = 0;
    pending.push(...stillPending);

    const effects = reduce(lifecycle, { now: tickNow, signals, resolutions, limits: job.limits });
    for (const entry of effects.entries) {
      evidence.record(entry);
    }
    if (lifecycle.done !== undefined) {
      break;
    }
    if (effects.prompt) {
      let accepted: boolean;
      try {
        accepted = client.sendPrompt(sessionId, job.prompt).accepted;
      } catch (error) {
        lifecycle.done = {
          outcome: "failed",
          failure: "prompt-failed",
          reason: `prompt dispatch failed: ${message(error)}`,
        };
        break;
      }
      if (!accepted) {
        lifecycle.done = {
          outcome: "failed",
          failure: "prompt-failed",
          reason: "the server rejected the prompt",
        };
        break;
      }
      lifecycle.prompted = true;
    }
    if (effects.poll) {
      pending.push(client.status());
    }
    scheduler.tick();
  }

  return finalize();
}
