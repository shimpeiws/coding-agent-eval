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

test("publication admission draft controls, public builds, clean replay and isolation", async (t) => {
  const root = repoRoot();
  const slug = "publication-admission-authority";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", targets: [] },
    { name: "defective", targets: ["INV-1", "INV-2"] },
    { name: "alternative", targets: [] },
    { name: "defective-write-before-admission", targets: ["INV-1"] },
    { name: "defective-denied-publishes-error", targets: ["INV-2"] },
    { name: "defective-no-release", targets: ["INV-5"] },
    { name: "defective-no-fencing", targets: ["INV-4"] },
    { name: "defective-disable-all", targets: ["INV-3"] },
    { name: "defective-diag-to-surface", targets: ["INV-2"] },
    { name: "defective-stale-write-after-release", targets: ["INV-1"] },
    { name: "starter", targets: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"] },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "publication-admission-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        // Build/import every defective control too: a syntax/import failure
        // must not masquerade as detection of the intended authority defect.
        assert.equal(installOffline(stage).ok, true);
        const publicTests = run("npm", ["test"], { cwd: stage });
        assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.targets.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 6);
        const failed = report.invariants.filter((inv) => !inv.passed).map((inv) => inv.id);
        for (const id of control.targets) assert.ok(failed.includes(id), `${control.name} must fail ${id}`);
        if (control.name === "starter") assert.deepEqual(failed, control.targets);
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
