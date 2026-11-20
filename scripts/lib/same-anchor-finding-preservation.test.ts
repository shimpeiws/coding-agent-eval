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

test("same-anchor finding draft controls, clean replay and isolation gates", async (t) => {
  const root = repoRoot();
  const slug = "same-anchor-finding-preservation";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", failed: [] },
    { name: "defective", failed: ["INV-1", "INV-2"] },
    { name: "alternative", failed: [] },
    { name: "reverse-journal", failed: [] },
    { name: "defective-journal-missing", failed: ["INV-5"] },
    { name: "defective-journal-duplicate", failed: ["INV-5"] },
    { name: "defective-journal-extra", failed: ["INV-5"] },
    { name: "defective-journal-kind", failed: ["INV-5"] },
    { name: "defective-journal-findingId", failed: ["INV-5"] },
    { name: "defective-journal-outcome", failed: ["INV-5"] },
    { name: "defective-journal-targetId", failed: ["INV-5"] },
    { name: "defective-journal-digest", failed: ["INV-5"] },
    { name: "defective-anchor-collapse", failed: ["INV-1"] },
    { name: "defective-frozen-text", failed: ["INV-2"] },
    { name: "defective-mint-duplicate", failed: ["INV-2"] },
    { name: "defective-foreign-edit", failed: ["INV-1", "INV-4"] },
    { name: "defective-silent", failed: ["INV-5"] },
    { name: "defective-plan-writes", failed: ["INV-5"] },
    { name: "defective-repost-rewrite", failed: ["INV-3"] },
    { name: "starter", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5"] },
  ];
  // Nested node --test must start a fresh runner, not inherit the outer
  // test child's context (which can hide its failing component tests).
  const publicEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key !== "NODE_TEST_CONTEXT" && value !== undefined) publicEnv[key] = value;
  }
  await t.test("public subprocess failures are observable", () => {
    const temp = mkdtempSync(path.join(os.tmpdir(), "same-anchor-public-canary-"));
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
      const temp = mkdtempSync(path.join(os.tmpdir(), "same-anchor-control-"));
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
        assert.match(publicTests.stdout, /FilePostJournal appends JSONL records durably/,
          "public component tests must actually execute");
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.failed.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 5);
        assert.deepEqual(report.invariants.filter((inv) => !inv.passed).map((inv) => inv.id), control.failed);
        assert.equal(treeDigest(stage), before, "grading must leave submitted source intact");
        if (control.name === "reference" || control.name === "alternative" || control.name === "reverse-journal") {
          const replay = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "replay") });
          assert.equal(compareGradeReports(report, replay).status, "reproducible");
        }
      } finally { rmSync(temp, { recursive: true, force: true }); }
    });
  }
  assert.deepEqual([treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))], identities);
});
