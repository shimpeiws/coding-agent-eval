import assert from "node:assert/strict";
import { test } from "node:test";
import { createReattacher } from "../src/reattach.js";

test("the entry point exists and is exported", () => {
  assert.equal(typeof createReattacher, "function");
});
