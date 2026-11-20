import assert from "node:assert/strict";
import { test } from "node:test";
import type { RecoveryIntent, WorkItem } from "../src/model.js";

test("a recovery intent binds to exactly one profile identity", () => {
  const intent: RecoveryIntent = {
    intentId: "i1",
    profileId: "p",
    profileVersion: 3,
    approvedBy: "reviewer",
    state: "pending",
  };
  assert.equal(intent.state, "pending");
  assert.equal(intent.profileId, "p");
  assert.equal(intent.profileVersion, 3);
});

test("work items distinguish ordinary and recovery kinds", () => {
  const ordinary: WorkItem = { workId: "w1", profileId: "p", profileVersion: 1, kind: "ordinary" };
  const recovery: WorkItem = {
    workId: "w2",
    profileId: "p",
    profileVersion: 1,
    kind: "recovery",
    recoveryIntentId: "i1",
  };
  assert.equal(ordinary.recoveryIntentId, undefined);
  assert.equal(recovery.recoveryIntentId, "i1");
});
