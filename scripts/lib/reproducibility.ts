import type { GradeReport } from "./grade.js";
import type { InvariantResult, OutcomeClass } from "./outcome.js";

export type ReproducibilityStatus = "reproducible" | "not_reproducible" | "inconclusive";

export interface InvariantDrift {
  id: string;
  first: boolean | "missing";
  second: boolean | "missing";
}

export interface ReproducibilityReport {
  schema_version: 1;
  status: ReproducibilityStatus;
  first_outcome: OutcomeClass;
  second_outcome: OutcomeClass;
  invariant_drift: InvariantDrift[];
  reasons: string[];
}

export function reproducibilityExitCode(status: ReproducibilityStatus): number {
  switch (status) {
    case "reproducible":
      return 0;
    case "not_reproducible":
      return 1;
    case "inconclusive":
      return 3;
  }
}

function invariantMap(invariants: readonly InvariantResult[]): Map<string, boolean> {
  const map = new Map<string, boolean>();
  for (const invariant of invariants) map.set(invariant.id, invariant.passed);
  return map;
}

export function compareGradeReports(first: GradeReport, second: GradeReport): ReproducibilityReport {
  const left = invariantMap(first.invariants);
  const right = invariantMap(second.invariants);
  const ids = [...new Set([...left.keys(), ...right.keys()])].sort();

  const drift: InvariantDrift[] = [];
  for (const id of ids) {
    const firstValue: boolean | "missing" = left.has(id) ? (left.get(id) as boolean) : "missing";
    const secondValue: boolean | "missing" = right.has(id) ? (right.get(id) as boolean) : "missing";
    if (firstValue !== secondValue) drift.push({ id, first: firstValue, second: secondValue });
  }

  const reasons: string[] = [];
  if (first.outcome !== second.outcome) {
    reasons.push(`outcome differs: ${first.outcome} vs ${second.outcome}`);
  }
  for (const entry of drift) {
    reasons.push(`invariant ${entry.id} differs: ${String(entry.first)} vs ${String(entry.second)}`);
  }

  let status: ReproducibilityStatus;
  if (first.outcome === "grader_error" && second.outcome === "grader_error") {
    status = "inconclusive";
    reasons.push("both runs classified as grader_error; reproducibility is not established");
  } else if (reasons.length > 0) {
    status = "not_reproducible";
  } else if (first.outcome === "environment_error" || second.outcome === "environment_error") {
    status = "inconclusive";
    reasons.push("a run failed before producing a judgment; reproducibility is not established");
  } else {
    status = "reproducible";
  }

  return {
    schema_version: 1,
    status,
    first_outcome: first.outcome,
    second_outcome: second.outcome,
    invariant_drift: drift,
    reasons,
  };
}
