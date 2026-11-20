import assert from "node:assert/strict";
import { test } from "node:test";
import { createLaneRunner } from "../src/loop.js";

test("the entry point exists and is exported", () => {
  assert.equal(typeof createLaneRunner, "function");
});
