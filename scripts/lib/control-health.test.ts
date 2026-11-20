import assert from "node:assert/strict";
import { test } from "node:test";
import { checkControl } from "./control-health.js";
import type { GradeReport } from "./grade.js";
import type { OutcomeClass } from "./outcome.js";

function report(outcome: OutcomeClass, failures: string[]): GradeReport {
  const ids = failures.map((_, index) => `INV-${index + 1}`);
  return {
    schema_version: 1,
    case_id: "synthetic-case",
    mode: "A",
    outcome,
    invariants: failures.map((detail, index) => ({
      id: ids[index] ?? `INV-${index + 1}`,
      description: `invariant ${index + 1}`,
      passed: false,
      detail,
    })),
    reasons: [],
    harness: {
      submitted: "/tmp/submitted",
      scratch: "/tmp/scratch",
      scratch_removed: true,
      workspace_install_ok: true,
      grader_install_ok: true,
      grader_status: 0,
      duration_ms: 1,
      expected_invariants: ids,
    },
    report_path: "/tmp/report.json",
  };
}

test("a defective control that crashes is not accepted as a correctly detected defect", () => {
  const broken = report("fail", [
    "quote-only flag not applied: AssertionError: submitted pipeline raised: SyntaxError: invalid syntax (pipeline.py, line 1)",
    "malformed kind not applied: AssertionError: submitted pipeline raised: SyntaxError: invalid syntax (pipeline.py, line 1)",
  ]);
  const check = checkControl(broken, "fail", "defective-never-flag");
  assert.equal(check.matched, false);
  assert.match(check.detail, /broken control/);
  assert.match(check.detail, /INV-1/);
});

test("build and import failures are rejected for every harness signature", () => {
  for (const detail of [
    "submitted workspace does not build: tsc exited 2",
    "submitted module cannot be imported: reference error",
    "required public API is missing",
    "module could not be loaded",
  ]) {
    const check = checkControl(report("fail", [detail]), "fail", "defective");
    assert.equal(check.matched, false, detail);
  }
});

test("a defective control failing its intended assertion is accepted", () => {
  const legitimate = report("fail", [
    "quote-only flag not applied: AssertionError: applied: got [313], want []",
  ]);
  const check = checkControl(legitimate, "fail", "defective");
  assert.equal(check.matched, true);
  assert.doesNotMatch(check.detail, /broken control/);
});

test("a control whose outcome differs from its expectation is rejected", () => {
  const passing = report("pass", []);
  assert.equal(checkControl(passing, "fail", "defective").matched, false);
  assert.equal(checkControl(passing, "pass", "reference").matched, true);
});
