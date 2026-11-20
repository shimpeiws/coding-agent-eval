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
import { assertControlFailureIsJudged } from "./control-health.js";
import { caseDir, repoRoot } from "./paths.js";

test("machine artifact draft controls, clean replay and isolation gates", async (t) => {
  const root = repoRoot();
  const slug = "machine-artifact-fidelity";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", failed: [] },
    { name: "defective", failed: ["INV-1", "INV-2"] },
    { name: "alternative", failed: [] },
    { name: "defective-hash-display", failed: ["INV-2"] },
    { name: "defective-emit-display", failed: ["INV-1", "INV-2"] },
    { name: "defective-fallback", failed: ["INV-4"] },
    { name: "defective-skip-integrity", failed: ["INV-5"] },
    { name: "defective-alias", failed: ["INV-6"] },
    { name: "defective-ignore-audit", failed: ["INV-3"] },
    { name: "starter", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"] },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "machine-artifact-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        assert.equal(installOffline(stage).ok, true);
        // Build every defective control too: a syntax failure must not
        // masquerade as detection of the intended export defect.
        const build = run("npm", ["run", "build"], { cwd: stage });
        assert.equal(build.ok, true, `${control.name} does not build:\n${build.stdout}${build.stderr}`);
        if (control.failed.length === 0 || control.name === "starter") {
          const publicTests = run("npm", ["test"], { cwd: stage });
          assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        }
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.failed.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 6);
        assertControlFailureIsJudged(report, control.name);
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
