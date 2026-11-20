import assert from "node:assert/strict";
import { test } from "node:test";
import { createReviewBoard, MemorySink } from "../src/index.js";

test("the board entry point exists", () =>
  assert.equal(typeof createReviewBoard, "function"));

test("the memory sink records published payloads", () => {
  const sink = new MemorySink();
  sink.publish("head-a", "F-1", "note");
  assert.deepEqual(sink.published, [{ head: "head-a", finding: "F-1", payload: "note" }]);
});
