import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateReal,
  evaluateSimulated,
  MemoryPatchStore,
  REFUSAL_VOCABULARY,
} from "../src/index.js";

test("the public gate entry points exist", () => {
  assert.equal(typeof evaluateReal, "function");
  assert.equal(typeof evaluateSimulated, "function");
});

test("the refusal vocabulary is a bounded list of nonempty codes", () => {
  assert.ok(REFUSAL_VOCABULARY.length > 0);
  for (const code of REFUSAL_VOCABULARY) {
    assert.equal(typeof code, "string");
    assert.ok(code.length > 0);
  }
});

test("the patch store serves raw stored bytes and records reads", () => {
  const stored = new Uint8Array([0x1f, 0x8b, 0x08]);
  const store = new MemoryPatchStore(new Map([["p.diff.gz", stored]]));
  assert.equal(store.read("p.diff.gz"), stored);
  assert.equal(store.read("missing.diff"), undefined);
  assert.deepEqual(store.reads, ["p.diff.gz", "missing.diff"]);
});
