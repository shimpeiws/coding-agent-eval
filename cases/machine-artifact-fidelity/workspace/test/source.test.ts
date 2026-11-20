import assert from "node:assert/strict";
import { test } from "node:test";
import { MemorySource, exportArtifact } from "../src/index.js";
test("the public export entry point exists", () => {
  assert.equal(typeof exportArtifact, "function");
});
test("the source distinguishes missing, unavailable and present empty bytes", () => {
  const empty = new Uint8Array();
  const source = new MemorySource(new Map([
    ["empty", { bytes: empty }],
    ["display-only", { bytes: null, auditFallback: "a display is not an original" }],
  ]));
  assert.equal(source.read("missing"), undefined);
  assert.equal(source.read("display-only")?.bytes, null);
  assert.equal(source.read("empty")?.bytes, empty);
  assert.deepEqual(source.reads, ["missing", "display-only", "empty"]);
});
