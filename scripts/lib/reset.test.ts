import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { removeByPrefix, resetCase } from "./reset.js";

function withTempRoot(run: (root: string) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "eval-reset-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("removeByPrefix removes only matching entries and tolerates a missing directory", () => {
  withTempRoot((root) => {
    mkdirSync(path.join(root, "case-a-scratch"));
    mkdirSync(path.join(root, "case-a-other"));
    mkdirSync(path.join(root, "case-b-scratch"));
    assert.equal(removeByPrefix(root, "case-a-"), 2);
    assert.equal(existsSync(path.join(root, "case-a-scratch")), false);
    assert.equal(existsSync(path.join(root, "case-a-other")), false);
    assert.equal(existsSync(path.join(root, "case-b-scratch")), true);
    assert.equal(removeByPrefix(path.join(root, "does-not-exist"), "x"), 0);
  });
});

test("resetCase skips the git restore when the workspace has no tracked files", () => {
  withTempRoot((root) => {
    mkdirSync(path.join(root, "cases", "demo", "workspace"), { recursive: true });
    const result = resetCase("demo", root);
    assert.equal(result.workspaceExists, true);
    assert.equal(result.gitRestored, false);
    assert.equal(result.gitRestoreSkippedReason, "workspace has no tracked files");
  });
});

test("resetCase clears scratch and reports for the slug, leaving other slugs alone", () => {
  withTempRoot((root) => {
    mkdirSync(path.join(root, "cases", "demo", "workspace"), { recursive: true });
    mkdirSync(path.join(root, "scratch", "demo-grade-1"), { recursive: true });
    mkdirSync(path.join(root, "scratch", "other-grade-1"), { recursive: true });
    mkdirSync(path.join(root, "out"), { recursive: true });
    writeFileSync(path.join(root, "out", "grade-demo-1.json"), "{}");
    writeFileSync(path.join(root, "out", "repro-demo-1.json"), "{}");
    writeFileSync(path.join(root, "out", "grade-other-1.json"), "{}");
    writeFileSync(path.join(root, "out", "repro-other-1.json"), "{}");

    const result = resetCase("demo", root);
    assert.equal(result.removedScratch, 1);
    assert.equal(result.removedOut, 2);
    assert.equal(existsSync(path.join(root, "out", "grade-demo-1.json")), false);
    assert.equal(existsSync(path.join(root, "out", "repro-demo-1.json")), false);
    assert.equal(existsSync(path.join(root, "scratch", "other-grade-1")), true);
    assert.equal(existsSync(path.join(root, "out", "grade-other-1.json")), true);
    assert.equal(existsSync(path.join(root, "out", "repro-other-1.json")), true);
  });
});

test("resetCase reports a missing workspace and still clears left-over state", () => {
  withTempRoot((root) => {
    mkdirSync(path.join(root, "scratch", "ghost-grade-1"), { recursive: true });
    const result = resetCase("ghost", root);
    assert.equal(result.workspaceExists, false);
    assert.equal(result.gitRestoreSkippedReason, "workspace directory does not exist");
    assert.equal(result.removedScratch, 1);
  });
});
