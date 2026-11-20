import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecollector } from "../src/recollect.js";

test("the entry point exists and is exported", () => {
  assert.equal(typeof createRecollector, "function");
});
