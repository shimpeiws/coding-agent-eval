import assert from "node:assert/strict";
import { test } from "node:test";
import { createDrain } from "../src/index.js";

test("the drain entry point exists", () => {
  assert.equal(typeof createDrain, "function");
});
