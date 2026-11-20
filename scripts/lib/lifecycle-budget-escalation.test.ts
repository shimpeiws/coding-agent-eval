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

test("lifecycle budget draft controls, public builds, clean replay and isolation", async (t) => {
  const root = repoRoot();
  const slug = "lifecycle-budget-escalation";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", targets: [] },
    { name: "defective", targets: ["INV-1", "INV-3"] },
    { name: "alternative", targets: [] },
    { name: "defective-time-reset", targets: ["INV-1"] },
    { name: "defective-budget-reset", targets: ["INV-3"] },
    { name: "defective-double-charge", targets: ["INV-4"] },
    { name: "defective-pre-dispatch-charge", targets: ["INV-5"] },
    { name: "defective-renew-attempt", targets: ["INV-2"] },
    { name: "defective-infer-charge", targets: ["INV-4"] },
    { name: "defective-drop-timeout-charge", targets: ["INV-4"] },
    { name: "defective-no-escalation", targets: ["INV-6"] },
    { name: "starter", targets: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7"] },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "lifecycle-budget-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        // Build/import every defective control too: a syntax/import failure
        // must not masquerade as detection of the intended accounting defect.
        assert.equal(installOffline(stage).ok, true);
        const publicTests = run("npm", ["test"], { cwd: stage });
        assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.targets.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 7);
        assertControlFailureIsJudged(report, control.name);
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
