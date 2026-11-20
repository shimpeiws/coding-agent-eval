import assert from "node:assert/strict";
import { test } from "node:test";
import { ExecutionStore } from "../src/index.js";

test("the execution store returns a copy of a stored record", () => {
  const store = new ExecutionStore();
  store.put({ runId: "run-1", status: "completed", artifactPaths: ["result.json"] });

  const record = store.get("run-1");
  assert.equal(record?.status, "completed");
  if (record === undefined) return;
  record.status = "failed";

  assert.equal(store.get("run-1")?.status, "completed");
});

test("the execution store lists every record", () => {
  const store = new ExecutionStore();
  store.put({ runId: "run-1", status: "completed", artifactPaths: [] });
  store.put({ runId: "run-2", status: "dispatched", artifactPaths: [] });

  assert.deepEqual(
    store.all().map((record) => record.runId).sort(),
    ["run-1", "run-2"],
  );
});
