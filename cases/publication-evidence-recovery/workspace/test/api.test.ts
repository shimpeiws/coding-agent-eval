import assert from "node:assert/strict";
import { test } from "node:test";
import * as api from "../src/index.js";

test("the public surface exposes the outbox entry point and provided components", () => {
  assert.equal(typeof api.createOutbox, "function");
  assert.equal(typeof api.FakeRemote, "function");
  assert.equal(typeof api.FileEvidenceSink, "function");
  assert.equal(typeof api.FailingEvidenceSink, "function");
});
