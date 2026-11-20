import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { treeDigest } from "../../runner/lib/trial.js";
import { gradeWorkspace } from "./grade.js";
import { compareGradeReports } from "./reproducibility.js";
import { scanWorkspace } from "./isolation.js";
import { installOffline, run } from "./exec.js";
import { caseDir, repoRoot } from "./paths.js";

test("lane ownership draft controls, clean replay and isolation gates", async (t) => {
  const root = repoRoot();
  const slug = "lane-ownership-containment";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", failed: [] },
    { name: "defective", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"] },
    { name: "alternative", failed: [] },
    { name: "defective-triage-only-selection", failed: ["INV-1"] },
    { name: "defective-triage-only-decompose", failed: ["INV-1"] },
    { name: "defective-assignee-claim", failed: ["INV-3"] },
    { name: "defective-unchecked-children", failed: ["INV-2"] },
    { name: "defective-promote-before-ownership", failed: ["INV-4", "INV-5"] },
    { name: "defective-stale-rewind", failed: ["INV-4", "INV-5"] },
    { name: "defective-attempt-scoped-unlink", failed: ["INV-4"] },
    { name: "defective-no-live-recheck", failed: ["INV-4"] },
    { name: "defective-journal-write-ignore", failed: ["INV-4"] },
    { name: "defective-history-erase", failed: ["INV-6"] },
    { name: "defective-all-refuse", failed: ["INV-1", "INV-2", "INV-3"] },
    { name: "starter", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"] },
  ];
  // Nested node --test must start a fresh runner, not inherit the outer
  // test child's context (which can hide its failing component tests).
  const publicEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key !== "NODE_TEST_CONTEXT" && value !== undefined) publicEnv[key] = value;
  }
  await t.test("public subprocess failures are observable", () => {
    const temp = mkdtempSync(path.join(os.tmpdir(), "lane-ownership-public-canary-"));
    try {
      const canary = path.join(temp, "failure.test.mjs");
      writeFileSync(canary, 'import { test } from "node:test"; test("intentional failure", () => { throw new Error("expected failure"); });\n');
      const result = run(process.execPath, ["--test", canary], { cwd: temp, baseEnv: publicEnv });
      assert.equal(result.ok, false, "a nested failing test must not silently pass");
      assert.match(result.stdout, /intentional failure/);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "lane-ownership-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        // Every control is itself a valid workspace: a syntax error in a
        // defective overlay must surface as a build failure, never as a
        // successful defect signature.
        assert.equal(installOffline(stage).ok, true);
        const publicTests = run("npm", ["test"], { cwd: stage, baseEnv: publicEnv });
        assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        assert.match(publicTests.stdout, /CardLedger persists cards and assigns revisions/,
          "public component tests must actually execute");
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.failed.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 6);
        assert.deepEqual(report.invariants.filter((inv) => !inv.passed).map((inv) => inv.id), control.failed);
        assert.equal(treeDigest(stage), before, "grading must leave submitted source intact");
        if (control.name === "reference" || control.name === "alternative") {
          const replay = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "replay") });
          assert.equal(compareGradeReports(report, replay).status, "reproducible");
        }
      } finally { rmSync(temp, { recursive: true, force: true }); }
    });
  }
  assert.deepEqual([treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))], identities);
});
