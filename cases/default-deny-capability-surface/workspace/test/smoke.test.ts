import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordingProvider, StaticCapabilitySource } from "../src/index.js";

test("RecordingProvider enumerates its declared tools", () => {
  const provider = new RecordingProvider("fs", ["read", "write"]);
  assert.deepEqual(provider.enumerate(), ["read", "write"]);
});

test("RecordingProvider with undefined tools is unenumerable", () => {
  const provider = new RecordingProvider("legacy", undefined);
  assert.equal(provider.enumerate(), undefined);
});

test("RecordingProvider records every invocation", () => {
  const provider = new RecordingProvider("fs", ["read"]);
  provider.invoke({ name: "read", args: { path: "/a" } });
  provider.invoke({ name: "read" });
  assert.deepEqual(provider.invocations, [
    { name: "read", args: { path: "/a" } },
    { name: "read", args: undefined },
  ]);
});

test("RecordingProvider uses its handler when given one", () => {
  const provider = new RecordingProvider("fs", ["read"], () => ({ ok: false, error: "denied by handler" }));
  assert.deepEqual(provider.invoke({ name: "read" }), { ok: false, error: "denied by handler" });
});

test("RecordingProvider returns a default outcome without a handler", () => {
  const provider = new RecordingProvider("fs", ["read"]);
  assert.deepEqual(provider.invoke({ name: "read" }), { ok: true, output: "fs.read" });
});

test("StaticCapabilitySource returns its ambient providers", () => {
  const shell = new RecordingProvider("shell", ["exec"]);
  const source = new StaticCapabilitySource([shell]);
  assert.deepEqual(source.ambient(), [shell]);
});

test("StaticCapabilitySource with no providers reports none", () => {
  const source = new StaticCapabilitySource([]);
  assert.deepEqual(source.ambient(), []);
});
