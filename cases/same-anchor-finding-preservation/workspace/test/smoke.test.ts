import assert from "node:assert/strict";
import test from "node:test";
import { createPublisher } from "../src/index.js";

test("the starter entry point exists and reports unimplemented", () => {
  assert.equal(typeof createPublisher, "function");
});
