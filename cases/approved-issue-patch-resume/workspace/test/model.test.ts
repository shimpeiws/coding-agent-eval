import { test } from "node:test";
import assert from "node:assert/strict";
import type { PatchPlan } from "../src/model.js";

void test("a patch plan binds an issue, actor, base revision and steps", () => {
  const plan: PatchPlan = {
    issueNumber: 88,
    agentId: "agent",
    baseRevision: 2,
    steps: [
      { op: "set-body", body: "approved body" },
      { op: "remove-label", label: "wip" },
    ],
  };
  assert.equal(plan.steps.length, 2);
  assert.equal(plan.steps[0]!.op, "set-body");
});
