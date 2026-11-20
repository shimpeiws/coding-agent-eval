import assert from "node:assert/strict";
import { test } from "node:test";
import { runPlan, ScriptedExecutor } from "../src/index.js";

test("the public plan entry point exists", () => {
  assert.equal(typeof runPlan, "function");
});

test("the scripted executor consumes outcomes in order and records contexts", () => {
  const executor = new ScriptedExecutor(new Map([
    ["op", [
      { status: "failed", failure: { kind: "transport", detail: "reset" } },
      { status: "ok", value: "done" },
    ]],
  ]));
  const op = { id: "op", mode: "inspect" as const, payload: "x" };
  const first = executor.attempt(op);
  assert.equal(first.status, "failed");
  const second = executor.attempt(op, { attempt: 2, lastFailure: "transport" });
  assert.equal(second.status, "ok");
  assert.deepEqual(executor.calls, [
    { operationId: "op" },
    { operationId: "op", context: { attempt: 2, lastFailure: "transport" } },
  ]);
  assert.equal(executor.attempt(op).status, "ok");
});
