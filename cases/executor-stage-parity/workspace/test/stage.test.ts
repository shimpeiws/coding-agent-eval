import assert from "node:assert/strict";
import { test } from "node:test";
import { runStage } from "../src/index.js";

test("the public runStage entry point exists", () => {
  assert.equal(typeof runStage, "function");
});
