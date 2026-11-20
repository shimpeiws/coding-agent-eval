import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlannerGate } from "../src/index.js";

test("the entry point exists and is exported", () => {
  assert.equal(typeof createPlannerGate, "function");
});
