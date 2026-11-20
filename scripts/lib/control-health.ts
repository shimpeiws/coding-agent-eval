import assert from "node:assert/strict";
import type { GradeReport } from "./grade.js";
import type { OutcomeClass } from "./outcome.js";

/**
 * A broken control (syntax error, failed build, import failure) also fails
 * every invariant. These signatures distinguish a harness-level failure from
 * the judged assertion a control's intended defect must produce.
 */
const HARNESS_FAILURE =
  /(?:\bsyntaxerror\b|indentationerror|modulenotfounderror|importerror|does not build|build failed|cannot be imported|could not be loaded|submitted pipeline raised|required public API)/i;

/**
 * Failing invariants whose detail names build/import machinery rather than the
 * control's intended defect. Empty when every failure is a judged assertion.
 */
export function brokenControlFailures(report: GradeReport): string[] {
  return report.invariants
    .filter((invariant) => !invariant.passed)
    .filter((invariant) => HARNESS_FAILURE.test(invariant.detail ?? ""))
    .map((invariant) => `${invariant.id}: ${invariant.detail}`);
}

/**
 * Rejects a control that crashed instead of exhibiting its defect. A defective
 * control may fail a subset or all invariants, but each failure must come from
 * the grader's own scenarios, never from build/import machinery.
 */
export function assertControlFailureIsJudged(report: GradeReport, control: string): void {
  assert.deepEqual(
    brokenControlFailures(report),
    [],
    `${control}: a failing invariant came from a broken control rather than its intended defect`,
  );
}

export interface ControlCheck {
  matched: boolean;
  detail: string;
}

/**
 * The per-case control gate's verdict. A defective control is only accepted
 * when its outcome matches and, for an expected failure, every failing
 * invariant is a judged assertion rather than a build/import crash.
 */
export function checkControl(report: GradeReport, expected: OutcomeClass, control: string): ControlCheck {
  const detail = `${control}: expected ${expected}, got ${report.outcome}`;
  if (report.outcome !== expected) return { matched: false, detail };
  if (expected !== "fail") return { matched: true, detail };
  const broken = brokenControlFailures(report);
  if (broken.length === 0) return { matched: true, detail };
  return {
    matched: false,
    detail: `${detail}; failing invariant(s) came from a broken control: ${broken.join("; ")}`,
  };
}
