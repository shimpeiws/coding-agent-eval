import assert from "node:assert/strict";
import test from "node:test";
import * as index from "../src/index.js";

test("index exports the provided surface", () => {
  assert.equal(typeof index.createSweeper, "function");
  assert.equal(typeof index.CardLedger, "function");
  assert.equal(typeof index.RunLedger, "function");
  assert.equal(typeof index.ResumeEventLog, "function");
  assert.equal(typeof index.CapacityFullError, "function");
});
