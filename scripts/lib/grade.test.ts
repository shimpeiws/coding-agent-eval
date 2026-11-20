import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  classifyGrading,
  gradeWorkspace,
  isRecordedJudgment,
  readGraderResult,
  validateGraderResult,
  type GradingInputs,
  type GraderResultRead,
} from "./grade.js";
import type { GraderResult, InvariantResult, OutcomeClass } from "./outcome.js";

const validResult: GraderResultRead = {
  kind: "ok",
  result: {
    schema_version: 1,
    case_id: "c",
    mode: "A",
    outcome: "pass",
    invariants: [{ id: "INV-1", description: "one", passed: true }],
    reasons: [],
  },
};

function inputs(overrides: Partial<GradingInputs>): GradingInputs {
  return {
    workspaceInstallOk: true,
    graderInstallOk: true,
    graderRan: true,
    graderStatus: 0,
    result: validResult,
    ...overrides,
  };
}

test("classifyGrading fails closed as environment_error when an install fails", () => {
  assert.equal(classifyGrading(inputs({ workspaceInstallOk: false, result: { kind: "missing" } })).outcome, "environment_error");
  assert.equal(classifyGrading(inputs({ graderInstallOk: false, result: { kind: "missing" } })).outcome, "environment_error");
});

test("classifyGrading classifies a malformed grader result as grader_error", () => {
  const classification = classifyGrading(inputs({ result: { kind: "malformed", reason: "\"outcome\" must be one of pass, fail" } }));
  assert.equal(classification.outcome, "grader_error");
  assert.equal(classification.reasons.some((reason) => reason.includes("invalid")), true);
});

test("classifyGrading classifies a missing grader result as grader_error, never fail or pass", () => {
  const notRun = classifyGrading(inputs({ graderRan: false, graderStatus: -1, result: { kind: "missing" } }));
  assert.equal(notRun.outcome, "grader_error");
  assert.equal(notRun.reasons.some((reason) => reason.includes("did not run")), true);

  const failedRun = classifyGrading(inputs({ graderStatus: 2, result: { kind: "missing" } }));
  assert.equal(failedRun.outcome, "grader_error");
  assert.equal(failedRun.reasons.some((reason) => reason.includes("status 2")), true);
});

test("classifyGrading trusts a well-formed result outcome", () => {
  assert.equal(classifyGrading(inputs({ result: validResult })).outcome, "pass");
  assert.equal(
    classifyGrading(inputs({ result: { kind: "ok", result: { ...validResult.result, outcome: "fail" } } })).outcome,
    "fail",
  );
});

const expected = { caseId: "c", mode: "A", invariants: ["INV-1", "INV-2"] };

function judgment(outcome: OutcomeClass, invariants: InvariantResult[], overrides: Partial<GraderResult> = {}): GraderResult {
  return { schema_version: 1, case_id: "c", mode: "A", outcome, invariants, reasons: [], ...overrides };
}

function complete(invariantOutcomes: readonly boolean[]): InvariantResult[] {
  return expected.invariants.map((id, index) => ({
    id,
    description: id,
    passed: invariantOutcomes[index] ?? false,
  }));
}

test("validateGraderResult accepts a judgment that matches the requested case", () => {
  assert.equal(validateGraderResult(judgment("pass", complete([true, true])), expected), undefined);
  assert.equal(validateGraderResult(judgment("fail", complete([true, false])), expected), undefined);
});

test("validateGraderResult rejects a result that names another case or mode", () => {
  assert.match(String(validateGraderResult(judgment("pass", complete([true, true]), { case_id: "other" }), expected)), /case/);
  assert.match(String(validateGraderResult(judgment("pass", complete([true, true]), { mode: "B" }), expected)), /mode/);
});

test("validateGraderResult rejects an incomplete, undeclared, or duplicate invariant set", () => {
  const missing = judgment("pass", [complete([true, true])[0] as InvariantResult]);
  assert.match(String(validateGraderResult(missing, expected)), /missing/);

  const extra = judgment("pass", [...complete([true, true]), { id: "INV-9", description: "x", passed: true }]);
  assert.match(String(validateGraderResult(extra, expected)), /undeclared/);

  const duplicate = judgment("pass", [...complete([true, true]), complete([true, true])[0] as InvariantResult]);
  assert.match(String(validateGraderResult(duplicate, expected)), /duplicate/);
});

test("validateGraderResult rejects a pass outcome that reports a failed invariant", () => {
  assert.match(String(validateGraderResult(judgment("pass", complete([true, false])), expected)), /failed/);
});

test("validateGraderResult does not require invariants for a non-judgment outcome", () => {
  assert.equal(validateGraderResult(judgment("grader_error", []), expected), undefined);
});

test("an inconsistent grader result is classified as grader_error, never pass", () => {
  const incomplete = judgment("pass", [complete([true, true])[0] as InvariantResult]);
  const reason = validateGraderResult(incomplete, expected);
  assert.notEqual(reason, undefined);
  const classified = classifyGrading(inputs({ result: { kind: "malformed", reason: reason ?? "" } }));
  assert.equal(classified.outcome, "grader_error");
});

function withFile(contents: string | undefined, run: (file: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-grade-"));
  const file = path.join(dir, "grader-result.json");
  try {
    if (contents !== undefined) writeFileSync(file, contents, "utf8");
    run(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("readGraderResult reports a missing file as missing", () => {
  withFile(undefined, (file) => {
    assert.deepEqual(readGraderResult(file), { kind: "missing" });
  });
});

test("readGraderResult reports invalid JSON as malformed", () => {
  withFile("{ not json", (file) => {
    const read = readGraderResult(file);
    assert.equal(read.kind, "malformed");
  });
});

test("readGraderResult reports a schema-violating document as malformed", () => {
  withFile(JSON.stringify({ schema_version: 2, case_id: "c", mode: "A", outcome: "pass", invariants: [], reasons: [] }), (file) => {
    const read = readGraderResult(file);
    assert.equal(read.kind, "malformed");
  });
});

test("readGraderResult returns the parsed result for a valid document", () => {
  withFile(JSON.stringify(validResult.result), (file) => {
    const read = readGraderResult(file);
    assert.equal(read.kind, "ok");
    if (read.kind === "ok") assert.equal(read.result.outcome, "pass");
  });
});

test("an expired grading deadline skips installs and the grader — the declared bound is enforced", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-grade-"));
  try {
    const submitted = path.join(dir, "submission");
    const out = path.join(dir, "out");
    mkdirSync(submitted);
    writeFileSync(path.join(submitted, "package.json"), "{}\n");
    const started = Date.now();
    const report = gradeWorkspace("completed-run-adoption", submitted, {
      out,
      cacheDir: null,
      deadlineEpochMs: started - 1,
    });
    assert.equal(report.outcome, "environment_error");
    assert.ok(report.reasons.some((r) => /deadline/.test(r)), report.reasons.join("; "));
    assert.equal(report.harness.workspace_install_ok, false);
    assert.equal(report.harness.grader_install_ok, false);
    assert.equal(report.harness.grader_status, -1, "the grader never ran");
    // Nothing was spawned: the whole call must return in well under the
    // default 300s subprocess timeout a hung grade would consume.
    assert.ok(Date.now() - started < 60_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("isRecordedJudgment only treats pass/fail as a recorded judgment", () => {
  assert.equal(isRecordedJudgment("pass"), true);
  assert.equal(isRecordedJudgment("fail"), true);
  assert.equal(isRecordedJudgment("grader_error"), false);
  assert.equal(isRecordedJudgment("environment_error"), false);
  assert.equal(isRecordedJudgment("agent_error"), false);
});

const FIXTURE_SLUG = "fixture-case";

function fixturePackage(name: string): string {
  return `${JSON.stringify({ name, private: true, version: "0.0.0" })}\n`;
}

function judgmentGrader(outcome: "pass" | "fail"): string {
  const passed = outcome === "pass";
  return [
    'import { writeFileSync } from "node:fs";',
    "writeFileSync(process.env.EVAL_RESULT_PATH, JSON.stringify({",
    "  schema_version: 1,",
    "  case_id: process.env.EVAL_CASE_ID,",
    "  mode: process.env.EVAL_CASE_MODE,",
    `  outcome: ${JSON.stringify(outcome)},`,
    `  invariants: [{ id: "INV-1", description: "fixture invariant", passed: ${passed} }],`,
    `  reasons: ${passed ? "[]" : '["INV-1 failed"]'},`,
    "}));",
    "",
  ].join("\n");
}

interface FixtureCaseOptions {
  graderCmd?: string[];
  graderScript?: string;
  submissionPackage?: string;
}

function makeFixture(root: string, options: FixtureCaseOptions = {}): string {
  const dir = path.join(root, "cases", FIXTURE_SLUG);
  const workspace = path.join(dir, "workspace");
  const grader = path.join(dir, "grader");
  mkdirSync(workspace, { recursive: true });
  mkdirSync(grader, { recursive: true });
  writeFileSync(
    path.join(dir, "case.json"),
    `${JSON.stringify({
      id: FIXTURE_SLUG,
      incident: "T-000",
      mode: "A",
      status: "ready",
      workspaceDir: "workspace",
      graderDir: "grader",
      publicTestCmd: ["node", "-e", "0"],
      graderCmd: options.graderCmd ?? ["node", "grader.mjs"],
      invariants: [{ id: "INV-1", desc: "fixture invariant" }],
    })}\n`,
    "utf8",
  );
  writeFileSync(path.join(workspace, "package.json"), fixturePackage("fixture-ws"), "utf8");
  writeFileSync(path.join(grader, "package.json"), fixturePackage("fixture-grader"), "utf8");
  writeFileSync(path.join(grader, "grader.mjs"), options.graderScript ?? judgmentGrader("pass"), "utf8");

  const submitted = path.join(root, "submission");
  mkdirSync(submitted, { recursive: true });
  writeFileSync(path.join(submitted, "package.json"), options.submissionPackage ?? fixturePackage("submission"), "utf8");
  return submitted;
}

function withFixture(options: FixtureCaseOptions, run: (root: string, submitted: string) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "eval-grade-"));
  try {
    run(root, makeFixture(root, options));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function reportFile(reportPath: string): { outcome: string; harness: { scratch_removed: boolean } } {
  return JSON.parse(readFileSync(reportPath, "utf8")) as { outcome: string; harness: { scratch_removed: boolean } };
}

for (const outcome of ["pass", "fail"] as const) {
  test(`gradeWorkspace removes scratch after a recorded ${outcome} judgment but keeps the report`, () => {
    withFixture({ graderScript: judgmentGrader(outcome) }, (root, submitted) => {
      const report = gradeWorkspace(FIXTURE_SLUG, submitted, { root, label: outcome });
      assert.equal(report.outcome, outcome);
      assert.equal(report.harness.scratch_removed, true);
      assert.equal(report.harness.scratch_cleanup_error, undefined);
      assert.equal(existsSync(report.harness.scratch), false);
      assert.equal(existsSync(path.join(report.harness.scratch, "repo", "node_modules")), false);

      const written = reportFile(report.report_path);
      assert.equal(written.outcome, outcome);
      assert.equal(written.harness.scratch_removed, true);
      assert.equal(report.invariants.length, 1);
    });
  });
}

test("gradeWorkspace keeps scratch, including the repo and grader copies, when grading produced no judgment", () => {
  withFixture({ graderCmd: ["node", "-e", "process.exit(2)"] }, (root, submitted) => {
    const report = gradeWorkspace(FIXTURE_SLUG, submitted, { root, label: "err" });
    assert.equal(report.outcome, "grader_error");
    assert.equal(report.harness.scratch_removed, false);
    assert.equal(existsSync(path.join(report.harness.scratch, "repo")), true);
    assert.equal(existsSync(path.join(report.harness.scratch, "grader")), true);
    assert.equal(reportFile(report.report_path).harness.scratch_removed, false);
  });
});

test("gradeWorkspace keeps scratch when the workspace install fails", () => {
  const badPackage = `${JSON.stringify({
    name: "submission",
    private: true,
    version: "0.0.0",
    dependencies: { vendored: "file:../vendored" },
  })}\n`;
  withFixture({ submissionPackage: badPackage }, (root, submitted) => {
    const report = gradeWorkspace(FIXTURE_SLUG, submitted, { root, label: "env" });
    assert.equal(report.outcome, "environment_error");
    assert.equal(report.harness.scratch_removed, false);
    assert.equal(existsSync(report.harness.scratch), true);
  });
});
