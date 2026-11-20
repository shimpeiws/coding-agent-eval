import assert from "node:assert/strict";
import { test } from "node:test";
import { applyManifest } from "../src/index.js";

test("applyManifest overlays written files on the cumulative change", () => {
  const base = { "a.ts": "base-a", "b.ts": "base-b" };
  const cumulative = { ...base, "c.ts": "round1-c" };
  const next = applyManifest(cumulative, { files: { "a.ts": "new-a", "d.ts": "new-d" }, reverted: [] }, base);
  assert.deepEqual(next, { "a.ts": "new-a", "b.ts": "base-b", "c.ts": "round1-c", "d.ts": "new-d" });
});

test("applyManifest restores reverted paths to their base content", () => {
  const base = { "a.ts": "base-a" };
  const cumulative = { "a.ts": "round1-a", "b.ts": "round1-b" };
  const next = applyManifest(cumulative, { files: {}, reverted: ["a.ts"] }, base);
  assert.deepEqual(next, { "a.ts": "base-a", "b.ts": "round1-b" });
});

test("applyManifest removes a reverted path the base does not carry", () => {
  const base = { "a.ts": "base-a" };
  const cumulative = { "a.ts": "round1-a", "b.ts": "round1-b" };
  const next = applyManifest(cumulative, { files: {}, reverted: ["b.ts"] }, base);
  assert.deepEqual(next, { "a.ts": "round1-a" });
});

test("applyManifest treats a path listed in files and reverted as reverted", () => {
  const base = { "a.ts": "base-a" };
  const next = applyManifest({ "a.ts": "x" }, { files: { "a.ts": "new-a" }, reverted: ["a.ts"] }, base);
  assert.deepEqual(next, { "a.ts": "base-a" });
});

test("applyManifest does not mutate its inputs", () => {
  const base = { "a.ts": "base-a" };
  const cumulative = { "a.ts": "round1-a" };
  const manifest = { files: { "b.ts": "new-b" }, reverted: ["a.ts"] };
  applyManifest(cumulative, manifest, base);
  assert.deepEqual(cumulative, { "a.ts": "round1-a" });
  assert.deepEqual(manifest.files, { "b.ts": "new-b" });
});
