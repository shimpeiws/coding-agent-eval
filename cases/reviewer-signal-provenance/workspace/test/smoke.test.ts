import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupervisor } from "../src/index.js";

test("the entry point exists and is exported", () => {
  assert.equal(typeof createSupervisor, "function");
});
