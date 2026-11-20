import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FileApprovalStore, FilePublicationSink } from "../src/index.js";

test("the file approval store round-trips manifests", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "approvals-"));
  try {
    const store = new FileApprovalStore(dir);
    assert.deepEqual(store.all(), []);
    const manifest = {
      reviewer: { provider: "prov-a", model: "x" },
      runId: "r1",
      artifactDigest: "d1",
      verdict: "approved" as const,
      dryRun: false,
    };
    store.put(manifest);
    assert.deepEqual(store.all(), [manifest]);
    assert.deepEqual(new FileApprovalStore(dir).all(), [manifest]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the file publication sink records each publication in order", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "publications-"));
  try {
    const sink = new FilePublicationSink(dir);
    sink.publish({ runId: "r1", artifactDigest: "d1" });
    sink.publish({ runId: "r2", artifactDigest: "d2", reviewer: { provider: "prov-a", model: "x" } });
    const records = sink.publications();
    assert.equal(records.length, 2);
    assert.equal(records[0]?.runId, "r1");
    assert.equal(records[0]?.reviewer, undefined);
    assert.deepEqual(records[1]?.reviewer, { provider: "prov-a", model: "x" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
