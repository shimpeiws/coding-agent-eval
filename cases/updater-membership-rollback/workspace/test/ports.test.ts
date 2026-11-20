import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryFS, MemorySource } from "../src/ports.js";

void test("MemoryFS scans, reads, writes and removes entries", () => {
  const fs = new MemoryFS([{ path: "a.txt", kind: "file", bytes: new Uint8Array([1, 2]) }]);
  assert.equal(fs.kind("a.txt"), "file");
  assert.deepEqual([...fs.read("a.txt")], [1, 2]);
  fs.write("b.txt", new Uint8Array([3]));
  assert.equal(fs.scan().length, 2);
  fs.remove("a.txt");
  assert.equal(fs.kind("a.txt"), undefined);
  assert.equal(fs.scan().length, 1);
});

void test("MemoryFS snapshot is a deep copy", () => {
  const fs = new MemoryFS([{ path: "a.txt", kind: "file", bytes: new Uint8Array([1]) }]);
  const snap = fs.snapshot();
  fs.write("a.txt", new Uint8Array([9]));
  assert.deepEqual([...snap[0]!.bytes!], [1]);
});

void test("MemorySource returns declared bytes and throws on missing", () => {
  const source = new MemorySource(new Map([["x", new Uint8Array([7])]]));
  assert.deepEqual([...source.fetch({ path: "x", digest: "sha256:" + "0".repeat(64) })], [7]);
  assert.throws(() => source.fetch({ path: "y", digest: "sha256:" + "0".repeat(64) }));
});
