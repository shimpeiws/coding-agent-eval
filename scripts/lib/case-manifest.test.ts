import assert from "node:assert/strict";
import { test } from "node:test";
import { validateCase } from "./case-manifest.js";

const valid = {
  id: "completed-run-adoption",
  incident: "F-018",
  mode: "A",
  status: "scaffold",
  workspaceDir: "workspace",
  graderDir: "grader",
  publicTestCmd: ["npm", "test"],
  graderCmd: ["npm", "test"],
  controls: { positive: "controls/reference", negative: "controls/defective" },
  invariants: [{ id: "INV-1", desc: "Completed executions are not dispatched again." }],
};

test("validateCase accepts a well-formed manifest", () => {
  const manifest = validateCase(valid, "test");
  assert.equal(manifest.id, "completed-run-adoption");
  assert.equal(manifest.controls.negative, "controls/defective");
  assert.equal(manifest.invariants.length, 1);
});

test("validateCase rejects a missing required field", () => {
  const broken = { ...valid } as Record<string, unknown>;
  delete broken["incident"];
  assert.throws(() => validateCase(broken, "test"), /incident/);
});

test("validateCase rejects an empty invariant list", () => {
  assert.throws(() => validateCase({ ...valid, invariants: [] }, "test"), /invariants/);
});

test("validateCase rejects an invariant without an id", () => {
  assert.throws(() => validateCase({ ...valid, invariants: [{ desc: "x" }] }, "test"), /invariants\[0\]\.id/);
});
