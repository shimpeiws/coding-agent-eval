import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createDrain, FailingEvidenceSink, FakeRemote, FileEvidenceSink,
} from "../src/index.js";
import type { EvidenceRecord, PublicationIntent } from "../src/types.js";

const intent: PublicationIntent = { kind: "review_post", title: "title", body: "body" };

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  const remote = new FakeRemote(path.join(root, "remote"));
  const evidenceDir = path.join(root, "evidence");
  const evidence = new FailingEvidenceSink(new FileEvidenceSink(evidenceDir));
  const deps = {
    remote, evidence, paths: { workDir: path.join(root, "work") },
    limits: { maxAttempts: 2 },
  };
  const records = (): EvidenceRecord[] => readdirSync(evidenceDir)
    .map((file) => JSON.parse(readFileSync(path.join(evidenceDir, file), "utf8")) as EvidenceRecord);
  return { root, remote, evidence, deps, records };
}

test("planning leaves remote-bound jobs open, including stale and confirmed markers", () => {
  const f = fixture();
  try {
    const drain = createDrain(f.deps);
    const id = drain.stage(intent);
    f.remote.publish({ key: id, intent: { ...intent, body: "stale" } });
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 0 });
    f.remote.publish({ key: id, intent });
    assert.equal(drain.plan().results[0]?.action, "finish");
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 0 });
    assert.equal(drain.commit().complete, true);
    assert.equal(f.remote.list().length, 2);
    const records = f.records();
    assert.equal(records.length, 1);
    assert.equal(records[0]?.kind, "reconciliation");
    if (records[0]?.kind === "reconciliation") {
      assert.deepEqual(records[0].original, {
        status: "unknown", requestId: "unknown", remaining: "unknown",
      });
    }
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test("a landed publish with lost evidence reconciles after reopen without reposting", () => {
  const f = fixture();
  try {
    let drain = createDrain(f.deps);
    const id = drain.stage(intent);
    f.evidence.failNext(1);
    assert.equal(drain.commit().complete, false);
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 1, remoteId: "pub-1" });
    drain.close();
    drain = createDrain(f.deps);
    assert.equal(drain.commit().complete, true);
    assert.equal(f.remote.list().length, 1);
    assert.equal(f.records().length, 1);
    assert.equal(f.records()[0]?.kind, "reconciliation");
    assert.equal(drain.commit().complete, true);
    assert.equal(f.records().length, 1);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test("refusals have one evidence record each and the budget stops retries", () => {
  const f = fixture();
  try {
    const drain = createDrain(f.deps);
    const id = drain.stage(intent);
    f.remote.failNext(2);
    assert.equal(drain.commit().complete, false);
    assert.equal(drain.jobs()[0]?.attempts, 1);
    assert.equal(drain.commit().complete, false);
    assert.equal(drain.jobs()[0]?.attempts, 2);
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.equal(drain.jobs()[0]?.state, "open");
    assert.equal(drain.commit().results[0]?.outcome, "stopped");
    assert.deepEqual(drain.jobs()[0], { id, state: "stopped", attempts: 2 });
    assert.deepEqual(f.records().map((record) => record.kind), ["attempt", "attempt"]);
    assert.equal(f.remote.list().length, 0);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test("a refusal with lost evidence is attested before a later retry", () => {
  const f = fixture();
  try {
    let drain = createDrain(f.deps);
    const id = drain.stage(intent);
    f.remote.failNext(1);
    f.evidence.failNext(1);
    assert.equal(drain.commit().complete, false);
    assert.equal(drain.jobs()[0]?.attempts, 1);
    drain.close();
    drain = createDrain(f.deps);
    assert.equal(drain.commit().complete, true);
    assert.deepEqual(drain.jobs()[0], { id, state: "settled", attempts: 2, remoteId: "pub-1" });
    const records = f.records();
    assert.equal(records.length, 2);
    assert.equal(records.filter((record) => record.kind === "attempt" && record.outcome === "failed").length, 1);
    assert.equal(records.filter((record) => record.kind === "attempt" && record.outcome === "published").length, 1);
    assert.equal(f.remote.list().length, 1);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
