import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InMemoryEvidence,
  ScriptedBus,
  type BusEvent,
  type ScheduledSignal,
} from "../src/index.js";

const OWN = "ses-own-1";
const OTHER = "ses-other-9";

function event(kind: string, refs: BusEvent["refs"], payload?: unknown): BusEvent {
  return { kind, refs, ...(payload === undefined ? {} : { payload }) };
}

function at(tick: number, signal: ScheduledSignal["signal"]): ScheduledSignal {
  return { tick, signal };
}

test("the scripted stream replays each signal at its scheduled tick", () => {
  const bus = new ScriptedBus({
    signals: [
      at(1, { type: "ready" }),
      at(3, { type: "event", event: event("step-finish", { session: OWN, step: OWN }, "p1") }),
      at(3, { type: "event", event: event("session-idle", { session: OWN }) }),
    ],
  });
  bus.stream.subscribe();
  assert.deepEqual(bus.stream.next(), { type: "quiet" });
  bus.scheduler.tick();
  assert.deepEqual(bus.stream.next(), { type: "ready" });
  bus.scheduler.tick();
  assert.deepEqual(bus.stream.next(), { type: "quiet" });
  bus.scheduler.tick();
  const first = bus.stream.next();
  assert.equal(first.type, "event");
  const second = bus.stream.next();
  assert.equal(second.type, "event");
  assert.deepEqual(bus.stream.next(), { type: "quiet" });
});

test("nothing is delivered before subscribe", () => {
  const bus = new ScriptedBus({ signals: [at(0, { type: "ready" })] });
  assert.deepEqual(bus.stream.next(), { type: "quiet" });
  bus.stream.subscribe();
  assert.equal(bus.stream.next().type, "ready");
});

test("after eof or error the stream stays quiet forever", () => {
  for (const end of [{ type: "eof" as const }, { type: "error" as const, message: "boom" }]) {
    const bus = new ScriptedBus({
      signals: [at(0, { type: "ready" }), at(1, end), at(2, { type: "event", event: event("message", { session: OWN }) })],
    });
    bus.stream.subscribe();
    assert.equal(bus.stream.next().type, "ready");
    bus.scheduler.tick();
    assert.equal(bus.stream.next().type, end.type);
    bus.scheduler.tick();
    assert.deepEqual(bus.stream.next(), { type: "quiet" });
    bus.scheduler.tick();
    assert.deepEqual(bus.stream.next(), { type: "quiet" });
  }
});

test("a status poll resolves at requestedAt + afterTicks and reports the scripted map", () => {
  const bus = new ScriptedBus({
    polls: [{ afterTicks: 2, sessions: { [OWN]: "idle", [OTHER]: "busy" } }],
  });
  const poll = bus.client.status();
  assert.equal(poll.requestedAt, 0);
  assert.equal(poll.resolvedAt, 2);
  assert.equal(poll.response(), undefined);
  bus.scheduler.tick();
  assert.equal(poll.response(), undefined);
  bus.scheduler.tick();
  assert.deepEqual(poll.response(), { [OWN]: "idle", [OTHER]: "busy" });
});

test("status polls are consumed in call order and the last one repeats", () => {
  const bus = new ScriptedBus({
    polls: [
      { afterTicks: 0, sessions: { [OWN]: "busy" } },
      { afterTicks: 0, sessions: { [OWN]: "idle" } },
    ],
  });
  assert.deepEqual(bus.client.status().response(), { [OWN]: "busy" });
  assert.deepEqual(bus.client.status().response(), { [OWN]: "idle" });
  assert.deepEqual(bus.client.status().response(), { [OWN]: "idle" });
});

test("client outcomes are consumed in call order, errors throw, and the last repeats", () => {
  const bus = new ScriptedBus({
    prompts: [{ accepted: true }, { accepted: false }, { error: "dispatch blew up" }],
    aborts: [{ aborted: true }, { error: "abort rejected" }],
    transcripts: [{ error: "fetch failed" }, { sessionId: OWN, entries: [{ role: "assistant", text: "done" }] }],
  });
  assert.deepEqual(bus.client.sendPrompt(OWN, "p"), { accepted: true });
  assert.deepEqual(bus.client.sendPrompt(OWN, "p"), { accepted: false });
  assert.throws(() => bus.client.sendPrompt(OWN, "p"), /dispatch blew up/);
  assert.throws(() => bus.client.sendPrompt(OWN, "p"), /dispatch blew up/);
  assert.deepEqual(bus.client.abortSession(OWN), { aborted: true });
  assert.throws(() => bus.client.abortSession(OWN), /abort rejected/);
  assert.throws(() => bus.client.fetchTranscript(OWN), /fetch failed/);
  assert.deepEqual(bus.client.fetchTranscript(OWN), {
    sessionId: OWN,
    entries: [{ role: "assistant", text: "done" }],
  });
});

test("a scripted createSession error throws; success returns the scripted id", () => {
  const failing = new ScriptedBus({ create: { error: "cannot create" } });
  assert.throws(() => failing.client.createSession({ jobId: "j", prompt: "p" }), /cannot create/);
  const ok = new ScriptedBus({ create: { sessionId: OWN } });
  assert.deepEqual(ok.client.createSession({ jobId: "j", prompt: "p" }), { sessionId: OWN });
});

test("the operation log records every call with its tick", () => {
  const bus = new ScriptedBus({ create: { sessionId: OWN }, signals: [at(1, { type: "ready" })] });
  bus.client.createSession({ jobId: "j", prompt: "p" });
  bus.stream.subscribe();
  bus.scheduler.tick();
  bus.stream.next();
  bus.client.sendPrompt(OWN, "p");
  bus.client.status();
  bus.client.abortSession(OWN);
  bus.client.fetchTranscript(OWN);
  assert.deepEqual(
    bus.operationLog().map((op) => [op.op, op.tick]),
    [
      ["create", 0],
      ["subscribe", 0],
      ["prompt", 1],
      ["status", 1],
      ["abort", 1],
      ["transcript", 1],
    ],
  );
  assert.equal(bus.operationLog().find((op) => op.op === "prompt")?.sessionId, OWN);
});

test("the evidence sink records entries in order", () => {
  const sink = new InMemoryEvidence();
  sink.record({ kind: "event", session: OWN, name: "step-finish", payload: "p1" });
  sink.record({ kind: "diagnostic", name: "diagnostic" });
  assert.equal(sink.entries().length, 2);
  assert.equal(sink.entries()[0]?.session, OWN);
  assert.equal(sink.entries()[1]?.payload, undefined);
});

test("stream events are handed out as copies, not the scripted objects", () => {
  const original = event("message", { session: OWN, message: OWN }, "body");
  const bus = new ScriptedBus({ signals: [at(0, { type: "event", event: original })] });
  bus.stream.subscribe();
  const signal = bus.stream.next();
  assert.equal(signal.type, "event");
  if (signal.type !== "event") return;
  assert.notEqual(signal.event, original);
  assert.notEqual(signal.event.refs, original.refs);
  assert.deepEqual(signal.event, original);
});
