import assert from "node:assert/strict";
import { test } from "node:test";
import { validateSelectionManifest } from "./submission-manifest.js";

const DIGEST = `sha256:${"a".repeat(64)}`;
const COMMIT = "b".repeat(40);

function trial(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slot: "batch-case-arm-r1",
    label: "trial-0123456789ab",
    arm: "arm",
    outcome: "fail",
    failed_invariants: ["INV-1"],
    role: "observed-failure",
    ...overrides,
  };
}

function passTrial(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return trial({ outcome: "pass", failed_invariants: [], role: "counterexample", ...overrides });
}

function task(slug: string, trials: unknown[], evidence: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slug,
    source_commit: COMMIT,
    task_sha256: DIGEST,
    workspace_tree_digest: DIGEST,
    grader_tree_digest: DIGEST,
    controls_tree_digest: DIGEST,
    failure_mechanism: "mechanism",
    evidence: {
      batch: "batch",
      plan_digest: null,
      config_digest: null,
      source_package_label: "pkg-v1",
      source_package_sha256: null,
      bundle_dir: "bundle",
      access: "packaged-inline",
      external_url: null,
      access_note: "note",
      trials,
      ...evidence,
    },
  };
}

function manifest(tasks: unknown[]): Record<string, unknown> {
  return {
    schema_version: 1,
    package: "pkg",
    selection: "sel-v1",
    selected_on: "2026-11-03",
    admission_source: "docs/reports/admission-matrix.md",
    tasks,
  };
}

test("a well-formed five-task manifest validates", () => {
  const problems = validateSelectionManifest(
    manifest(["a", "b", "c", "d", "e"].map((slug) => task(slug, [trial(), passTrial()]))),
  );
  assert.deepEqual(problems, []);
});

test("exactly five tasks are required", () => {
  const problems = validateSelectionManifest(manifest(["a", "b"].map((slug) => task(slug, [trial(), passTrial()]))));
  assert.ok(problems.some((p) => p.includes("exactly 5")));
});

test("every task needs an observed failure and a counterexample", () => {
  const onlyPassing = manifest([...["a", "b", "c", "d"].map((s) => task(s, [trial(), passTrial()])), task("e", [passTrial()])]);
  const problems = validateSelectionManifest(onlyPassing);
  assert.ok(problems.some((p) => p.includes("observed failure")));
});

test("a task with no passing trial needs counterexample_note", () => {
  const failing = ["a", "b", "c", "d"].map((s) => task(s, [trial(), passTrial()]));
  failing.push(task("e", [trial()]));
  const without = validateSelectionManifest(manifest(failing));
  assert.ok(without.some((p) => p.includes("counterexample_note")));
  failing[4] = task("e", [trial()], { counterexample_note: "counterexample is the packaged reference control" });
  const with_ = validateSelectionManifest(manifest(failing));
  assert.deepEqual(with_, []);
});

test("a failing trial must name its failed invariants and carry role observed-failure", () => {
  const bad = manifest(
    ["a", "b", "c", "d"].map((s) => task(s, [trial(), passTrial()])).concat([
      task("e", [trial({ failed_invariants: [] }), passTrial()]),
    ]),
  );
  const problems = validateSelectionManifest(bad);
  assert.ok(problems.some((p) => p.includes("must name failed invariants")));
});

test("a passing trial must have empty failed_invariants and role counterexample", () => {
  const bad = manifest(
    ["a", "b", "c", "d"].map((s) => task(s, [trial(), passTrial()])).concat([
      task("e", [trial(), passTrial({ failed_invariants: ["INV-2"] })]),
    ]),
  );
  const problems = validateSelectionManifest(bad);
  assert.ok(problems.some((p) => p.includes("passing trial")));
});

test("digests must be sha256:64-hex and commits 40-hex", () => {
  const badTask = task("e", [trial(), passTrial()]);
  (badTask as Record<string, unknown>).grader_tree_digest = "sha256:nothex";
  (badTask as Record<string, unknown>).source_commit = "abc";
  const problems = validateSelectionManifest(
    manifest(["a", "b", "c", "d"].map((s) => task(s, [trial(), passTrial()])).concat([badTask])),
  );
  assert.ok(problems.some((p) => p.includes("grader_tree_digest")));
  assert.ok(problems.some((p) => p.includes("source_commit")));
});

test("duplicate slugs are rejected", () => {
  const problems = validateSelectionManifest(
    manifest(["a", "a", "b", "c", "d"].map((s) => task(s, [trial(), passTrial()]))),
  );
  assert.ok(problems.some((p) => p.includes("duplicate slug")));
});
