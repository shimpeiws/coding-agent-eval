import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import path from "node:path";
import { cacheDir, caseDir, casesDir, outDir, repoRoot, scratchDir, timestamp } from "./paths.js";

test("repoRoot resolves to the repository root regardless of directory name", () => {
  const root = repoRoot();
  assert.equal(existsSync(path.join(root, "package.json")), true);
  assert.equal(existsSync(path.join(root, "tsconfig.json")), true);
  // Assert the package identity, not the checkout directory's name: a clone or
  // worktree directory may be named anything, while package.json travels with
  // the repository.
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
    name?: unknown;
  };
  assert.equal(manifest.name, "coding-agent-eval");
  assert.equal(path.basename(casesDir(root)), "cases");
  assert.equal(path.basename(scratchDir(root)), "scratch");
  assert.equal(path.basename(outDir(root)), "out");
  assert.equal(path.basename(cacheDir(root)), "npm");
});

test("caseDir joins the slug under cases", () => {
  const root = repoRoot();
  assert.equal(caseDir("durable-review-state", root), path.join(casesDir(root), "durable-review-state"));
});

test("timestamp is deterministic for a fixed date", () => {
  const fixed = new Date("2026-10-14T03:10:28.123Z");
  assert.equal(timestamp(fixed), "20261014T031028123Z");
});
