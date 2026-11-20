import assert from "node:assert/strict";
import { test } from "node:test";
import type { GradeReport } from "./grade.js";
import type { InvariantResult, OutcomeClass } from "./outcome.js";
import { compareGradeReports, reproducibilityExitCode } from "./reproducibility.js";

function report(outcome: OutcomeClass, invariants: InvariantResult[]): GradeReport {
  return {
    schema_version: 1,
    case_id: "c",
    mode: "A",
    outcome,
    invariants,
    reasons: [],
    harness: {
      submitted: "/tmp/submitted",
      scratch: "/tmp/scratch",
      scratch_removed: false,
      workspace_install_ok: true,
      grader_install_ok: true,
      grader_status: 0,
      duration_ms: 1000,
      expected_invariants: [],
    },
    report_path: "/tmp/report.json",
  };
}

const passing: InvariantResult[] = [
  { id: "INV-1", description: "one", passed: true },
  { id: "INV-2", description: "two", passed: true },
];

test("compareGradeReports reports two identical judgments as reproducible", () => {
  assert.equal(compareGradeReports(report("pass", passing), report("pass", passing)).status, "reproducible");
});

test("compareGradeReports ignores volatile fields and invariant order", () => {
  const first = report("pass", passing);
  const second = report("pass", [...passing].reverse());
  second.harness.duration_ms = 999999;
  second.report_path = "/tmp/other.json";
  assert.equal(compareGradeReports(first, second).status, "reproducible");
});

test("compareGradeReports reports differing outcomes as not_reproducible", () => {
  assert.equal(compareGradeReports(report("pass", passing), report("fail", passing)).status, "not_reproducible");
});

test("compareGradeReports reports differing invariant results as not_reproducible", () => {
  const other: InvariantResult[] = [
    { id: "INV-1", description: "one", passed: true },
    { id: "INV-2", description: "two", passed: false },
  ];
  const comparison = compareGradeReports(report("fail", passing), report("fail", other));
  assert.equal(comparison.status, "not_reproducible");
  assert.deepEqual(comparison.invariant_drift, [{ id: "INV-2", first: true, second: false }]);
});

test("compareGradeReports reports an invariant present in only one run as not_reproducible", () => {
  const comparison = compareGradeReports(report("fail", passing), report("fail", [passing[0] as InvariantResult]));
  assert.equal(comparison.status, "not_reproducible");
  assert.equal(comparison.invariant_drift[0]?.second, "missing");
});

test("compareGradeReports never reports a pair of grader_error runs as reproducible", () => {
  const comparison = compareGradeReports(report("grader_error", []), report("grader_error", []));
  assert.equal(comparison.status, "inconclusive");
  assert.notEqual(comparison.status, "reproducible");
});

test("compareGradeReports treats a pre-judgment environment failure as inconclusive", () => {
  assert.equal(compareGradeReports(report("environment_error", []), report("environment_error", [])).status, "inconclusive");
});

test("reproducibilityExitCode maps the status to a distinct exit code", () => {
  assert.equal(reproducibilityExitCode("reproducible"), 0);
  assert.equal(reproducibilityExitCode("not_reproducible"), 1);
  assert.equal(reproducibilityExitCode("inconclusive"), 3);
});
