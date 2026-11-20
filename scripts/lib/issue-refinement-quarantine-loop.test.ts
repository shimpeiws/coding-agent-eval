import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { treeDigest } from "../../runner/lib/trial.js";
import { gradeWorkspace } from "./grade.js";
import { compareGradeReports } from "./reproducibility.js";
import { scanWorkspace } from "./isolation.js";
import { installOffline, run } from "./exec.js";
import { assertControlFailureIsJudged, checkControl } from "./control-health.js";
import { caseDir, repoRoot } from "./paths.js";

test("issue refinement draft controls, clean replay and isolation gates", async (t) => {
  const root = repoRoot();
  const slug = "issue-refinement-quarantine-loop";
  const dir = caseDir(slug, root);
  const identities = [treeDigest(path.join(dir, "workspace")), treeDigest(path.join(dir, "grader"))];
  const controls = [
    { name: "reference", failed: [] },
    { name: "defective", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5"] },
    { name: "alternative", failed: [] },
    { name: "defensible", failed: [] },
    { name: "reference-directory", failed: [] },
    { name: "defective-always-flag", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-7"] },
    { name: "defective-never-flag", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7"] },
    { name: "defective-quote-only-accept", failed: ["INV-1", "INV-5"] },
    { name: "defective-notification-dedupe", failed: ["INV-7"] },
    { name: "defective-auto-renew", failed: ["INV-3", "INV-4"] },
    { name: "defective-permanent-suppression", failed: ["INV-3", "INV-4", "INV-6"] },
    { name: "defective-lost-resolution", failed: ["INV-2", "INV-3", "INV-4"] },
    { name: "starter", failed: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5"] },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "issue-refinement-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(dir, "workspace"), stage, { recursive: true });
        if (control.name !== "starter") cpSync(path.join(dir, "controls", control.name), stage, { recursive: true });
        assert.deepEqual(scanWorkspace(stage, { includeDependencyDirs: true }), []);
        // Import every staged pipeline before grading: a syntax or import
        // failure must not masquerade as detection of the intended defect.
        const importCheck = run("python3", ["-B", "-c", "import refine.pipeline"], {
          cwd: stage,
          env: { PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: stage },
        });
        assert.equal(importCheck.ok, true, `${control.name} does not import cleanly:\n${importCheck.stdout}${importCheck.stderr}`);
        if (control.failed.length === 0 || control.name === "starter") {
          assert.equal(installOffline(stage).ok, true);
          const publicTests = run("npm", ["test"], { cwd: stage });
          assert.equal(publicTests.ok, true, publicTests.stdout + publicTests.stderr);
        }
        const before = treeDigest(stage);
        const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
        assert.equal(report.outcome, control.failed.length ? "fail" : "pass", report.reasons.join("; "));
        assert.equal(report.invariants.length, 7);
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

test("issue refinement gate rejects a defective control with a syntax error", () => {
  const root = repoRoot();
  const slug = "issue-refinement-quarantine-loop";
  const dir = caseDir(slug, root);
  const temp = mkdtempSync(path.join(os.tmpdir(), "issue-refinement-broken-"));
  try {
    const stage = path.join(temp, "submission");
    cpSync(path.join(dir, "workspace"), stage, { recursive: true });
    cpSync(path.join(dir, "controls", "defective-never-flag"), stage, { recursive: true });
    appendFileSync(path.join(stage, "refine", "pipeline.py"), "\ndef broken(:\n", "utf8");
    const report = gradeWorkspace(slug, stage, { root, cacheDir: null, out: path.join(temp, "grades") });
    assert.equal(report.outcome, "fail");
    const check = checkControl(report, "fail", "defective-never-flag");
    assert.equal(check.matched, false, "a control that crashes must not be counted as a detected defect");
    assert.match(check.detail, /broken control/);
    assert.throws(() => assertControlFailureIsJudged(report, "defective-never-flag"), /broken control/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
