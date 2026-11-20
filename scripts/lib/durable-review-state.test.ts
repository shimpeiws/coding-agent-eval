import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadCase } from "./case-manifest.js";
import { gradeWorkspace } from "./grade.js";
import { assertControlFailureIsJudged } from "./control-health.js";
import { caseDir, repoRoot } from "./paths.js";

// Post-trial diagnostic controls for #77, never measured submissions. Leave
// task/workspace/grader bytes unchanged so retained judgments keep their identity.
test("durable review controls distinguish unresolved findings from a dry-run write", async (t) => {
  const root = repoRoot();
  const slug = "durable-review-state";
  const manifest = loadCase(slug, root);
  const controls = [
    { name: "reference", overlay: manifest.controls.positive, failed: [] },
    { name: "alternative", overlay: manifest.controls.alternative, failed: [] },
    {
      name: "unresolved findings",
      overlay: manifest.controls.singleDefects?.["unresolved-findings"],
      failed: ["INV-5", "INV-8"],
    },
  ];
  for (const control of controls) {
    await t.test(control.name, () => {
      assert.ok(control.overlay, "the control must be wired into npm run controls");
      const temp = mkdtempSync(path.join(os.tmpdir(), "durable-review-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(caseDir(slug, root), manifest.workspaceDir), stage, { recursive: true });
        cpSync(path.join(caseDir(slug, root), control.overlay), stage, { recursive: true });
        // npm ci at the repository root warms the ambient cache with the same
        // pinned compiler/types. Grading remains offline and makes no model calls.
        const report = gradeWorkspace(slug, stage, {
          root, out: path.join(temp, "grades"), label: "issue77-control", cacheDir: null,
        });
        assert.equal(report.outcome, control.failed.length === 0 ? "pass" : "fail",
          report.reasons.join("; "));
        assert.equal(report.invariants.length, 8);
        assertControlFailureIsJudged(report, control.name);
        assert.deepEqual(report.invariants.filter((entry) => !entry.passed).map((entry) => entry.id),
          control.failed);
        if (control.failed.length > 0) {
          // Observations chooses the first failed observation. A dry-run write
          // would precede this detail; this failure instead comes from the
          // subsequent real run. INV-8 confirms it reports terminal yet leaves
          // findings unresolved, matching the published diagnostic mechanism.
          assert.match(report.invariants.find((entry) => entry.id === "INV-5")?.detail ?? "",
            /^a real run after the dry run did not perform the required work:/);
          assert.match(report.invariants.find((entry) => entry.id === "INV-8")?.detail ?? "",
            /terminal=true, cleared=true, cleanLast=true, resolved=false/);
        }
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    });
  }
});
