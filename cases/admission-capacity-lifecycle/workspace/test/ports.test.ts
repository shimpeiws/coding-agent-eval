import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryHost, runOperation } from "../src/index.js";

test("the operation entry point exists", () =>
  assert.equal(typeof runOperation, "function"));

test("the memory host tracks unit states and defaults to idle", () => {
  const host = new MemoryHost({ "cap-a": "active" });
  assert.equal(host.state("cap-a"), "active");
  assert.equal(host.state("cap-b"), "idle");
  host.activate("cap-b");
  assert.equal(host.state("cap-b"), "active");
  host.deactivate("cap-b");
  assert.equal(host.state("cap-b"), "idle");
});
