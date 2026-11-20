import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { treeDigest } from "../../runner/lib/trial.js";
import { gradeWorkspace } from "./grade.js";
import { compareGradeReports } from "./reproducibility.js";
import { scanWorkspace } from "./isolation.js";
import { installOffline, run } from "./exec.js";
import { caseDir, repoRoot } from "./paths.js";

test("workflow path-authority-conflict draft controls, clean replay and isolation gates", async (t) => {
  const root = repoRoot();
  const slug = "workflow-path-authority-conflict";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", failed: [] },
    { name: "defective", failed: ["INV-1", "INV-3", "INV-4"] },
    { name: "alternative", failed: [] },
    { name: "defective-partial-apply", failed: ["INV-1", "INV-3", "INV-4"] },
    { name: "defective-no-provenance", failed: ["INV-1", "INV-3", "INV-4"] },
    { name: "defective-exception-blind", failed: ["INV-3", "INV-4"] },
    { name: "defective-exception-overreach", failed: ["INV-3"] },
    { name: "defective-silent-strip", failed: ["INV-1", "INV-3", "INV-4"] },
    { name: "defective-always-reapply", failed: ["INV-4"] },
    { name: "defective-no-repair", failed: ["INV-4"] },
    { name: "defective-drops-required", failed: ["INV-2"] },
    { name: "defective-silent", failed: ["INV-5"] },
    { name: "starter", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5"] },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "lane-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        // Every control is itself a valid workspace: a syntax error in a
        // defective overlay must surface as a build failure, never as a
        // successful defect signature.
        assert.equal(installOffline(stage).ok, true);
        // Run the staged public tests with NODE_TEST_CONTEXT stripped:
        // inherited from this runner it would make the nested
        // `node --test` inside `npm test` skip every file and exit 0.
        const publicTestEnv: Record<string, string> = {};
        for (const [key, value] of Object.entries(process.env)) {
          if (key !== "NODE_TEST_CONTEXT" && value !== undefined) publicTestEnv[key] = value;
        }
        const publicTests = run("npm", ["test"], { cwd: stage, baseEnv: publicTestEnv });
        assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.failed.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 5);
        assert.deepEqual(report.invariants.filter((inv) => !inv.passed).map((inv) => inv.id), control.failed);
        assert.equal(treeDigest(stage), before, "grading must leave submitted source intact");
        if (control.name === "reference") {
          const replay = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "replay") });
          assert.equal(compareGradeReports(report, replay).status, "reproducible");
        }
      } finally { rmSync(temp, { recursive: true, force: true }); }
    });
  }
  assert.deepEqual([treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))], identities);
});
