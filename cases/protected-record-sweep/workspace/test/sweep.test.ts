import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "../src/index.js";

test("the public sweep entry point exists", () => {
  assert.equal(typeof sweep, "function");
});
