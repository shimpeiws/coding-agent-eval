import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryIntentLedger, LaunchError, ScriptedLauncher, StaticCapacity } from "../src/ports.js";
import type { RecoveryIntent } from "../src/model.js";

const intent = (id: string, state: "pending" | "consumed" = "pending"): RecoveryIntent => ({
  intentId: id,
  profileId: "p",
  profileVersion: 1,
  approvedBy: "reviewer",
  state,
});

test("InMemoryIntentLedger durably records consumption", () => {
  const ledger = new InMemoryIntentLedger([intent("i1"), intent("i2")]);
  assert.equal(ledger.get("i1")?.state, "pending");
  ledger.markConsumed("i1");
  assert.equal(ledger.get("i1")?.state, "consumed");
  assert.equal(ledger.get("i2")?.state, "pending");
  assert.equal(ledger.get("missing"), undefined);
  assert.deepEqual(
    ledger.snapshot().map((item) => item.intentId),
    ["i1", "i2"],
  );
});

test("InMemoryIntentLedger can fail a consumption write", () => {
  const ledger = new InMemoryIntentLedger([intent("i1")]);
  ledger.failNextConsumption();
  assert.throws(() => ledger.markConsumed("i1"));
  assert.equal(ledger.get("i1")?.state, "pending");
  ledger.markConsumed("i1");
  assert.equal(ledger.get("i1")?.state, "consumed");
});

test("StaticCapacity reports and adjusts free slots", () => {
  const capacity = new StaticCapacity(2);
  assert.equal(capacity.freeSlots(), 2);
  capacity.set(0);
  assert.equal(capacity.freeSlots(), 0);
});

test("ScriptedLauncher records calls, occupies slots, and throws on scripted failure", () => {
  const launcher = new ScriptedLauncher(1, new Set(["w-bad"]));
  const work = { workId: "w1", profileId: "p", profileVersion: 1, kind: "recovery" as const };
  assert.equal(launcher.freeSlots(), 1);
  const handle = launcher.spawn(work, "i1");
  assert.equal(handle.recoveryIntentId, "i1");
  assert.equal(launcher.freeSlots(), 0);
  assert.deepEqual(launcher.spawnCalls(), [{ workId: "w1", recoveryIntentId: "i1" }]);
  assert.throws(() => launcher.spawn({ ...work, workId: "w-bad" }), LaunchError);
  assert.equal(launcher.spawnCalls().length, 2, "every spawn attempt is recorded");
});
