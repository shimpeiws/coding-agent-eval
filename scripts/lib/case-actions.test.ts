import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { resolveInstallCache } from "./case-actions.js";

test("resolveInstallCache defaults to the sealed case cache", () => {
  const expected = path.join("root", ".eval-cache", "npm");
  assert.equal(resolveInstallCache("root"), expected);
  assert.equal(resolveInstallCache("root", {}), expected);
});

test("resolveInstallCache selects the ambient cache for a null cache directory", () => {
  assert.equal(resolveInstallCache("root", { cacheDir: null }), undefined);
});

test("resolveInstallCache honors an explicit cache directory", () => {
  assert.equal(resolveInstallCache("root", { cacheDir: "/tmp/cache" }), "/tmp/cache");
});
