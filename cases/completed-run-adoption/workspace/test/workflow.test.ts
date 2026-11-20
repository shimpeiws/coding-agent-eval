import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ExecutionStore,
  FakeCredentialResolver,
  MANIFEST_FILE,
  RESULT_FILE,
  UnresolvedCredentialError,
  submit,
  type Dispatcher,
  type ExecutionRecord,
  type ExportManifest,
  type ExportMetadata,
  type WorkflowRequest,
} from "../src/index.js";

class RecordingDispatcher implements Dispatcher {
  calls = 0;
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  dispatch(request: WorkflowRequest): ExecutionRecord {
    this.calls += 1;
    const result = path.join(this.dir, "result.json");
    writeFileSync(result, JSON.stringify({ executionId: request.executionId, status: "ok" }), "utf8");
    return { runId: request.executionId, status: "completed", artifactPaths: [result] };
  }
}

function makeTempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "adoption-workflow-"));
}

test("submit dispatches an execution that has not completed and exports its artifacts", () => {
  const dir = makeTempDir();
  const dest = path.join(dir, "export");
  try {
    const store = new ExecutionStore();
    const dispatcher = new RecordingDispatcher(dir);

    const outcome = submit(
      { executionId: "run-9", export: { destination: dest } },
      { store, dispatcher, credentials: new FakeCredentialResolver() },
    );

    assert.equal(outcome.dispatched, true);
    assert.equal(dispatcher.calls, 1);
    assert.equal(store.get("run-9")?.status, "completed");

    const metadata = JSON.parse(readFileSync(path.join(dest, RESULT_FILE), "utf8")) as ExportMetadata;
    assert.equal(metadata.executionId, "run-9");
    assert.equal(metadata.destination, dest);

    const manifest = JSON.parse(readFileSync(path.join(dest, MANIFEST_FILE), "utf8")) as ExportManifest;
    assert.equal(manifest.entries.length > 0, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("submit keeps the dispatched record when its export is refused", () => {
  const dir = makeTempDir();
  const dest = path.join(dir, "export");
  try {
    const store = new ExecutionStore();
    const dispatcher = new RecordingDispatcher(dir);

    assert.throws(
      () =>
        submit(
          { executionId: "run-5", credentialsRef: "cred-missing", export: { destination: dest } },
          { store, dispatcher, credentials: new FakeCredentialResolver() },
        ),
      UnresolvedCredentialError,
    );

    assert.equal(dispatcher.calls, 1);
    assert.equal(store.get("run-5")?.status, "completed");
    assert.equal(store.get("run-5")?.exportedTo, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
