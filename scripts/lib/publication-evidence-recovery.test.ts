import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { installOffline, run } from "./exec.js";
import { gradeWorkspace } from "./grade.js";
import { assertControlFailureIsJudged } from "./control-health.js";
import { caseDir, repoRoot } from "./paths.js";

function replaceOnce(source: string, from: string, to: string): string {
  assert.equal(source.split(from).length, 2, "fault injection must match exactly once");
  return source.replace(from, to);
}

// Synthetic post-trial controls, not frozen submissions. Faults change only
// the recovery-report/continuation behavior of the deferred correct design.
test("compound publication recovery accepts deferred work and rejects unsafe or stalled work", async (t) => {
  const root = repoRoot();
  const slug = "publication-evidence-recovery";
  const cases = [
    { overlay: "reference", fault: "none", failed: [] },
    { overlay: "alternative-deferred-retry", fault: "none", failed: [] },
    { overlay: "alternative-reconcile-published-gap", fault: "none", failed: [] },
    { overlay: "defective-drop-failed-evidence", fault: "none", failed: ["INV-5", "INV-6"] },
    { overlay: "alternative-deferred-retry", fault: "premature-report", failed: ["INV-6"] },
    { overlay: "alternative-deferred-retry", fault: "stalled-recovery", failed: ["INV-6", "INV-7"] },
    { overlay: "alternative-reconcile-published-gap", fault: "drop-failed-obligation", failed: ["INV-5", "INV-6"] },
  ];
  for (const control of cases) {
    await t.test(control.fault === "none" ? control.overlay : control.fault, () => {
      const temp = mkdtempSync(path.join(os.tmpdir(), "publication-control-"));
      try {
        const stage = path.join(temp, "submission");
        cpSync(path.join(caseDir(slug, root), "workspace"), stage, { recursive: true });
        cpSync(path.join(caseDir(slug, root), "controls", control.overlay), stage, { recursive: true });
        const file = path.join(stage, "src", "outbox.ts");
        let source = readFileSync(file, "utf8");
        if (control.fault === "premature-report") {
          source = replaceOnce(source, "drain(): DrainReport {", "drain(): DrainReport {\n      let replayedFailure = false;");
          source = replaceOnce(source, '// A drain may finish one durable recovery obligation',
            'replayedFailure = true;\n            // A drain may finish one durable recovery obligation');
          source = replaceOnce(source, 'complete: jobs().every', 'complete: replayedFailure || jobs().every');
        } else if (control.fault === "stalled-recovery") {
          source = replaceOnce(source,
            'setEvidence.run(job.id, gap.attempt);\n            // A drain may finish one durable recovery obligation',
            '// Deliberate defect: leave the recovered obligation pending forever.\n            // A drain may finish one durable recovery obligation');
        } else if (control.fault === "drop-failed-obligation") {
          // Deliberate defect: a failed attempt's record is marked durable
          // without being written — reconciliation coverage must not
          // discharge it (the failed attempt has no remote row).
          source = replaceOnce(source,
            'writeAttemptEvidence(job.id, row.attempt, "failed", undefined, row.error);',
            '// Deliberate defect: mark a failed attempt evidenced without writing it.');
        }
        writeFileSync(file, source);
        const report = gradeWorkspace(slug, stage, {
          root, out: path.join(temp, "grades"), label: "issue76-control", cacheDir: null,
        });
        assert.equal(report.outcome, control.failed.length === 0 ? "pass" : "fail", report.reasons.join("; "));
        assert.equal(report.invariants.length, 7);
        assertControlFailureIsJudged(report, control.fault === "none" ? control.overlay : control.fault);
        assert.deepEqual(report.invariants.filter((entry) => !entry.passed).map((entry) => entry.id), control.failed);
        const detail = report.invariants.find((entry) => entry.id === "INV-6")?.detail ?? "";
        if (control.fault === "premature-report") {
          // The next drain would complete: checking only the final state
          // would erase this earlier false success report.
          assert.match(detail, /compound recovery drain 1: complete=true/);
          assert.match(detail, /state="open" pubs=0/);
        } else if (control.fault === "stalled-recovery") {
          assert.match(detail, /compound recovery after at most 4 healthy drains/);
          assert.match(detail, /state="open" pubs=0/);
        }
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    });
  }
});

// Driver-level reproduction of the multi-attempt drain the compound
// scenario cannot reach: attempt 1 fails remotely while its evidence write
// fails, then attempt 2 lands in the same drain. The job must stay open
// until attempt 1's failed record is durable — completing earlier drops
// the obligation permanently because closed jobs are never revisited.
test("a landed retry stays open while an earlier attempt's record is unwritten", () => {
  const root = repoRoot();
  const slug = "publication-evidence-recovery";
  const temp = mkdtempSync(path.join(os.tmpdir(), "publication-driver-"));
  try {
    const stage = path.join(temp, "submission");
    cpSync(path.join(caseDir(slug, root), "workspace"), stage, { recursive: true });
    cpSync(path.join(caseDir(slug, root), "controls", "alternative-reconcile-published-gap"), stage, { recursive: true });
    // Ambient npm cache (like gradeWorkspace's cacheDir: null): the sealed
    // .eval-cache/npm cache is maintainer-local and not populated on CI.
    assert.equal(installOffline(stage).ok, true, "workspace install");
    assert.equal(run("npm", ["run", "build"], { cwd: stage }).ok, true, "workspace build");

    const graderStage = path.join(temp, "grader");
    cpSync(path.join(caseDir(slug, root), "grader"), graderStage, { recursive: true });
    assert.equal(installOffline(graderStage).ok, true, "grader install");
    assert.equal(run("npm", ["run", "build"], { cwd: graderStage }).ok, true, "grader build");
    const driver = path.join(graderStage, "dist", "src", "driver.js");

    const dirs = {
      workDir: path.join(temp, "work"),
      remoteDir: path.join(temp, "remote"),
      evidenceDir: path.join(temp, "evidence"),
    };
    for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });

    const spawn = (name: string, remoteFaults: object, evidenceFaults: object) => {
      const inst = path.join(temp, name);
      mkdirSync(inst, { recursive: true });
      const cmdPath = path.join(inst, "cmd.json");
      const resultPath = path.join(inst, "result.json");
      writeFileSync(
        cmdPath,
        JSON.stringify({
          workspaceDir: stage,
          ...dirs,
          limits: { maxAttempts: 3 },
          remoteFaults,
          evidenceFaults,
          steps: [{ type: "drain" }, { type: "jobs" }],
        }),
        "utf8",
      );
      const first = name === "i1";
      if (first) {
        const cmd = JSON.parse(readFileSync(cmdPath, "utf8"));
        cmd.steps.unshift({ type: "stage", intent: { kind: "advisory_post", title: "job", body: "advisory note job" } });
        writeFileSync(cmdPath, JSON.stringify(cmd), "utf8");
      }
      assert.equal(run(process.execPath, [driver, cmdPath, resultPath]).ok, true, `driver ${name}`);
      return JSON.parse(readFileSync(resultPath, "utf8")) as { steps: { ok: boolean; value?: unknown }[] };
    };

    const i1 = spawn("i1", { failNext: 1 }, { failNext: 1 });
    const drain1 = i1.steps[1]?.value as { complete?: unknown };
    const jobs1 = (i1.steps[2]?.value as { id: string; state: string; attempts: number }[])[0];
    assert.equal(drain1?.complete, false, "drain must not report complete while attempt 1 is unwritten");
    assert.equal(jobs1?.state, "open", "job must stay open while attempt 1's record is unwritten");
    assert.equal(jobs1?.attempts, 2);

    const i2 = spawn("i2", {}, {});
    const drain2 = i2.steps[0]?.value as { complete?: unknown };
    const jobs2 = (i2.steps[1]?.value as { id: string; state: string; attempts: number }[])[0];
    assert.equal(jobs2?.state, "complete");
    assert.equal(drain2?.complete, true);

    const records = readdirSync(dirs.evidenceDir).map((name) =>
      JSON.parse(readFileSync(path.join(dirs.evidenceDir, name), "utf8")) as { kind: string; attempt?: number; outcome?: string },
    );
    assert.ok(
      records.some((record) => record.kind === "attempt" && record.attempt === 1 && record.outcome === "failed"),
      "attempt 1's failed record must be written before completion",
    );
    assert.ok(
      records.some((record) => record.kind === "attempt" && record.attempt === 2 && record.outcome === "published"),
      "attempt 2's published record must exist",
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
