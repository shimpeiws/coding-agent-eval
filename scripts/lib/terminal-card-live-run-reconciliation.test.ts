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

test("terminal card draft controls, clean replay and isolation gates", async (t) => {
  const root = repoRoot();
  const slug = "terminal-card-live-run-reconciliation";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", failed: [] },
    { name: "defective", failed: ["INV-1", "INV-2", "INV-3", "INV-4"] },
    { name: "alternative", failed: [] },
    { name: "defective-live-forever", failed: ["INV-1", "INV-2", "INV-4"] },
    { name: "defective-wipe-history", failed: ["INV-7"] },
    { name: "defective-misbind", failed: ["INV-4", "INV-5"] },
    { name: "defective-retry-resurrect", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6"] },
    { name: "defective-double-settle", failed: ["INV-3", "INV-6", "INV-7"] },
    { name: "defective-ignore-budget", failed: ["INV-3"] },
    { name: "defective-eager-settle", failed: ["INV-1", "INV-3", "INV-4", "INV-5"] },
    { name: "starter", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7"] },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "terminal-card-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        if (control.failed.length === 0 || control.name === "starter") {
          assert.equal(installOffline(stage).ok, true);
          const publicTests = run("npm", ["test"], { cwd: stage });
          assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        }
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.failed.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 7);
        if (control.failed.length > 0) {
          const blob = `${report.reasons.join(" ")} ${report.invariants.map((inv) => inv.detail ?? "").join(" ")}`;
          assert.equal(blob.includes("does not build"), false, `${control.name} must fail by behavior, not by failing to build`);
        }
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
