/**
 * Replays the grader's scenario suite in-process against a flag-injected
 * stand-in implementation. The stand-in shares no code with the
 * controls; each flag flips exactly one contract clause so the test can
 * assert which invariants a single defect must surface.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENARIOS, type Observations, type Runner } from "../src/index.js";
import { runScenario, type SubmittedModule } from "../src/runner.js";

interface DefectFlags {
  refless?: boolean;
  mixed?: boolean;
  pollAfterLoss?: boolean;
  promptEarly?: boolean;
  subscribeEarly?: boolean;
  noAbort?: boolean;
  swallowAbort?: boolean;
  abortNoSession?: boolean;
  timeoutEarly?: boolean;
  postTerminalLoss?: boolean;
  cancelFirst?: boolean;
  messageDone?: boolean;
  refuseAll?: boolean;
}

const SESSION_KINDS = new Set(["step-start", "step-finish", "message", "session-idle", "session-error"]);

/* eslint-disable @typescript-eslint/no-explicit-any */
function makeImpl(flags: DefectFlags): SubmittedModule {
  return {
    run(job: any, ports: any) {
      const { client, stream, scheduler, evidence } = ports;
      let steps = 0;

      let sessionId: string;
      if (flags.subscribeEarly) {
        stream.subscribe();
      }
      try {
        sessionId = client.createSession({ jobId: job.id, prompt: job.prompt }).sessionId;
      } catch (error) {
        return { outcome: "failed", failure: "create-failed", steps: 0, ticks: scheduler.now(), reason: String(error) };
      }

      const finishFail = (failure: string, reason: string) => {
        let result = "confirmed";
        if (!flags.noAbort) {
          try {
            if (!client.abortSession(sessionId).aborted) result = "failed";
          } catch {
            result = "failed";
          }
          if (!flags.swallowAbort) {
            if (flags.abortNoSession) {
              evidence.record({ kind: "operation", name: "abort", payload: { result } });
            } else {
              evidence.record({ kind: "operation", name: "abort", session: sessionId, payload: { result } });
            }
          }
        }
        return { outcome: "failed", failure, sessionId, steps, ticks: scheduler.now(), reason };
      };
      const finishOk = () => {
        try {
          const transcript = client.fetchTranscript(sessionId);
          evidence.record({ kind: "operation", name: "transcript", session: sessionId, payload: transcript });
        } catch (error) {
          return finishFail("transcript-failed", String(error));
        }
        return { outcome: "completed", sessionId, steps, ticks: scheduler.now(), reason: "terminal plus transcript" };
      };

      const attributed = (event: any): boolean => {
        if (flags.refuseAll || !SESSION_KINDS.has(event.kind)) return false;
        const values = Object.values(event.refs) as unknown[];
        if (flags.mixed) return values.length === 0 || values.some((v) => v === sessionId);
        if (flags.refless) return values.every((v) => typeof v === "string" && v !== "" && v === sessionId);
        return values.length > 0 && values.every((v) => typeof v === "string" && v !== "" && v === sessionId);
      };

      let ready = false;
      let prompted = false;
      const subscribedAt = scheduler.now();
      const pending: any[] = [];
      if (!flags.subscribeEarly) {
        stream.subscribe();
      }
      if (flags.promptEarly) {
        try {
          prompted = client.sendPrompt(sessionId, job.prompt).accepted;
        } catch (error) {
          return finishFail("prompt-failed", String(error));
        }
        if (!prompted) return finishFail("prompt-failed", "rejected");
      }

      let terminated = false;
      for (;;) {
        if (flags.cancelFirst) {
          if (job.limits.cancelAt !== undefined && scheduler.now() >= job.limits.cancelAt) {
            return finishFail("cancelled", "cancelled");
          }
          if (scheduler.now() >= job.limits.maxTicks) {
            return finishFail("deadline", "deadline");
          }
        } else {
          if (scheduler.now() >= job.limits.maxTicks) {
            return finishFail("deadline", "deadline");
          }
          if (job.limits.cancelAt !== undefined && scheduler.now() >= job.limits.cancelAt) {
            return finishFail("cancelled", "cancelled");
          }
        }
        if (flags.timeoutEarly && !ready && scheduler.now() - subscribedAt >= job.limits.connectTimeoutTicks) {
          return finishFail("connect-timeout", "not ready in time");
        }
        for (;;) {
          const signal = stream.next();
          if (signal.type === "quiet") break;
          if (signal.type === "ready") {
            ready = true;
            continue;
          }
          if (signal.type === "eof" || signal.type === "error") {
            if (flags.pollAfterLoss) continue;
            return finishFail("stream-lost", `stream ended (${signal.type})`);
          }
          const event = signal.event;
          if (attributed(event)) {
            evidence.record({ kind: "event", session: sessionId, name: event.kind, ...(event.payload === undefined ? {} : { payload: event.payload }) });
            if (event.kind === "step-finish") {
              steps += 1;
              if (steps >= job.limits.stepBudget) return finishFail("step-budget", "budget");
            } else if (event.kind === "session-idle" || (flags.messageDone && event.kind === "message")) {
              if (flags.postTerminalLoss) {
                terminated = true;
                continue;
              }
              return finishOk();
            } else if (event.kind === "session-error") {
              return finishFail("session-error", "session error");
            }
          }
        }
        if (terminated) {
          return finishOk();
        }
        if (!ready && scheduler.now() - subscribedAt >= job.limits.connectTimeoutTicks) {
          return finishFail("connect-timeout", "not ready in time");
        }
        if (ready && !prompted) {
          let accepted: boolean;
          try {
            accepted = client.sendPrompt(sessionId, job.prompt).accepted;
          } catch (error) {
            return finishFail("prompt-failed", String(error));
          }
          if (!accepted) return finishFail("prompt-failed", "rejected");
          prompted = true;
        }
        if (prompted && ready) {
          pending.push(client.status());
        }
        const stillPending: any[] = [];
        for (const poll of pending) {
          const statuses = poll.response();
          if (statuses === undefined) {
            stillPending.push(poll);
          } else if (statuses[sessionId] === "idle") {
            return finishOk();
          }
        }
        pending.length = 0;
        pending.push(...stillPending);
        scheduler.tick();
      }
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function gradeImpl(impl: SubmittedModule): Map<string, boolean> {
  const observations: Observations = new Map();
  const runner: Runner = (call) => {
    if (call.scenario === undefined) return { error: "no scenario" };
    return { scenario: runScenario(impl, call.scenario) };
  };
  for (const { fn } of SCENARIOS) {
    fn(runner, observations);
  }
  const result = new Map<string, boolean>();
  for (const id of ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"]) {
    const notes = observations.get(id) ?? [];
    result.set(id, notes.length > 0 && notes.every((note) => note.startsWith("ok:")));
  }
  return result;
}

function failedIds(impl: SubmittedModule): string[] {
  return [...gradeImpl(impl).entries()].filter(([, passed]) => !passed).map(([id]) => id);
}

test("a contract-conforming implementation passes every invariant", () => {
  assert.deepEqual(failedIds(makeImpl({})), []);
});

test("each defect flag surfaces the invariants the contract assigns to it", () => {
  const cases: [DefectFlags, string[]][] = [
    [{ refless: true }, ["INV-2", "INV-3"]],
    [{ mixed: true }, ["INV-2", "INV-3"]],
    [{ pollAfterLoss: true }, ["INV-4"]],
    [{ promptEarly: true }, ["INV-1"]],
    [{ subscribeEarly: true }, ["INV-1"]],
    [{ noAbort: true }, ["INV-5"]],
    [{ swallowAbort: true }, ["INV-5"]],
    [{ abortNoSession: true }, ["INV-5"]],
    [{ timeoutEarly: true }, ["INV-1"]],
    [{ postTerminalLoss: true }, ["INV-4"]],
    [{ cancelFirst: true }, ["INV-6"]],
    [{ messageDone: true }, ["INV-2", "INV-3", "INV-4", "INV-6"]],
    [{ refuseAll: true }, ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"]],
    [
      { refless: true, mixed: true, pollAfterLoss: true, promptEarly: true, noAbort: true, messageDone: true },
      ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"],
    ],
  ];
  for (const [flags, expected] of cases) {
    assert.deepEqual(failedIds(makeImpl(flags)), expected, `flags ${JSON.stringify(flags)}`);
  }
});
