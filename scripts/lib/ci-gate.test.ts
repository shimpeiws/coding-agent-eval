import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateGate, type GateInput, type JobResult } from "./ci-gate.js";

function input(overrides: {
  mode?: string;
  slugs?: string[];
  results?: Partial<GateInput["results"]>;
}): GateInput {
  return {
    mode: overrides.mode ?? "full",
    slugs: overrides.slugs ?? [],
    results: {
      classify: "success",
      root: "skipped",
      submission: "skipped",
      case: "skipped",
      ...overrides.results,
    },
  };
}

const FULL_GREEN: Partial<GateInput["results"]> = {
  root: "success",
  submission: "success",
  case: "skipped",
};

test("gate passes a full run with no case slugs", () => {
  const verdict = evaluateGate(input({ results: FULL_GREEN }));
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.problems, []);
});

test("gate passes a full run with case slugs", () => {
  const verdict = evaluateGate(
    input({ slugs: ["case-a"], results: { ...FULL_GREEN, case: "success" } }),
  );
  assert.equal(verdict.ok, true);
});

test("gate fails when a required job fails", () => {
  for (const job of ["root", "submission"] as const) {
    const verdict = evaluateGate(
      input({ results: { ...FULL_GREEN, [job]: "failure" as JobResult } }),
    );
    assert.equal(verdict.ok, false, job);
  }
});

test("gate fails on unexpected skips", () => {
  const verdict = evaluateGate(
    input({ slugs: ["case-a"], results: { ...FULL_GREEN, case: "skipped" } }),
  );
  assert.equal(verdict.ok, false);
  assert.match(verdict.problems.join("\n"), /case/);
});

test("gate fails when a job that should have run was skipped", () => {
  for (const job of ["root", "submission"] as const) {
    const verdict = evaluateGate(
      input({ results: { ...FULL_GREEN, [job]: "skipped" as JobResult } }),
    );
    assert.equal(verdict.ok, false, job);
  }
});

test("gate fails when classify did not succeed", () => {
  for (const result of ["failure", "cancelled", "skipped"] as const) {
    const verdict = evaluateGate(
      input({ results: { ...FULL_GREEN, classify: result } }),
    );
    assert.equal(verdict.ok, false, result);
  }
});

test("gate fails on cancelled or failed jobs anywhere", () => {
  const verdict = evaluateGate(
    input({ results: { ...FULL_GREEN, case: "cancelled" } }),
  );
  assert.equal(verdict.ok, false);
});

test("gate fails on missing or invalid mode", () => {
  for (const mode of ["", "bogus", "FULL"]) {
    const verdict = evaluateGate(input({ mode, results: FULL_GREEN }));
    assert.equal(verdict.ok, false, JSON.stringify(mode));
  }
});

test("gate treats neutral results as failures", () => {
  const verdict = evaluateGate(
    input({ results: { ...FULL_GREEN, root: "neutral" } }),
  );
  assert.equal(verdict.ok, false);
});
