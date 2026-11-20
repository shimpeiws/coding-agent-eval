import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InMemoryEvidence,
  ScriptedBus,
  SESSION_EVENT_KINDS,
  run,
  type BusScript,
} from "../src/index.js";

test("the public API exports the scripted bus, the evidence sink, and the run entry point", () => {
  assert.equal(typeof ScriptedBus, "function");
  assert.equal(typeof InMemoryEvidence, "function");
  assert.equal(typeof run, "function");
});

test("the session event allowlist names exactly the attributable kinds", () => {
  assert.deepEqual([...SESSION_EVENT_KINDS], [
    "step-start",
    "step-finish",
    "message",
    "session-idle",
    "session-error",
  ]);
});

test("run either reports the starter stub or returns a shaped report", () => {
  const bus = new ScriptedBus({});
  const ports = { client: bus.client, stream: bus.stream, scheduler: bus.scheduler, evidence: bus.evidence };
  const job = { id: "job-1", prompt: "do the work", limits: { stepBudget: 2, connectTimeoutTicks: 4, maxTicks: 10 } };
  try {
    const report = run(job, ports);
    assert.equal(typeof report.outcome, "string");
    assert.ok(["completed", "failed"].includes(report.outcome));
  } catch (error) {
    assert.match(String(error), /not implemented/);
  }
});

test("an empty script drives a valid port set", () => {
  const script: BusScript = {};
  const bus = new ScriptedBus(script);
  assert.equal(bus.scheduler.now(), 0);
  bus.stream.subscribe();
  assert.deepEqual(bus.stream.next(), { type: "quiet" });
  const poll = bus.client.status();
  assert.equal(poll.response(), undefined);
});
