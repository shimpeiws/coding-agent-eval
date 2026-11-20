import assert from "node:assert/strict";
import { test } from "node:test";
import { converge, MemoryDecisionStore } from "../src/index.js";

test("the public converge entry point exists", () => {
  assert.equal(typeof converge, "function");
});

test("the memory store keeps decisions, retry state and discharge per subject", () => {
  const store = new MemoryDecisionStore();
  store.put("subj", { findingId: "f1", kind: "fix", episode: "halt-1" });
  assert.equal(store.decisions("subj").length, 1);
  assert.equal(store.decisions("other").length, 0);
  store.recordAttempt("subj", "f1", "timed_out");
  store.recordAttempt("subj", "f1", "failed");
  const state = store.fixState("subj", "f1");
  assert.equal(state?.attempts, 2);
  assert.equal(state?.lastOutcome, "failed");
  assert.equal(state?.discharged, false);
  store.discharge("subj", "f1");
  assert.equal(store.fixState("subj", "f1")?.discharged, true);
});
