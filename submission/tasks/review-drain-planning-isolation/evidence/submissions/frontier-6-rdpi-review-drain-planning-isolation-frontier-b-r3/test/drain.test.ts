import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createDrain, FakeRemote, FailingEvidenceSink, FileEvidenceSink,
  type EvidenceRecord, type PublicationIntent,
} from "../src/index.js";

const intent: PublicationIntent = { kind: "review_post", title: "review", body: "body" };

function evidenceAt(dir: string): EvidenceRecord[] {
  return readdirSync(dir).map(name =>
    JSON.parse(readFileSync(path.join(dir, name), "utf8")) as EvidenceRecord);
}

test("planning preserves open jobs and never publishes, even with markers or exhausted budget", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    const remote = new FakeRemote(path.join(root, "remote"));
    const drain = createDrain({ remote, evidence: new FileEvidenceSink(path.join(root, "evidence")),
      paths: { workDir: path.join(root, "work") }, limits: { maxAttempts: 0 } });
    const id = drain.stage(intent);
    remote.publish({ key: id, intent: { ...intent, body: "stale" } });
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 0 });
    assert.equal(remote.list().length, 1);
    remote.publish({ key: id, intent });
    assert.equal(drain.plan().results[0]?.action, "finish");
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 0 });
    assert.equal(remote.list().length, 2);
    assert.equal(drain.commit().complete, true);
    assert.deepEqual(evidenceAt(path.join(root, "evidence"))[0], {
      kind: "reconciliation", jobId: id, remoteId: "pub-2",
      confirmed: { id: "pub-2", seq: 2 },
      original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
    });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a stale marker does not prevent the job's own publication", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    const remote = new FakeRemote(path.join(root, "remote"));
    const drain = createDrain({ remote, evidence: new FileEvidenceSink(path.join(root, "evidence")),
      paths: { workDir: path.join(root, "work") }, limits: { maxAttempts: 1 } });
    const id = drain.stage(intent);
    remote.publish({ key: id, intent: { ...intent, title: "old" } });
    assert.equal(drain.commit().complete, true);
    assert.equal(drain.jobs()[0]?.attempts, 1);
    assert.equal(remote.list().length, 2);
    assert.equal(remote.list()[1]?.intent.title, intent.title);
    assert.equal(drain.jobs()[0]?.remoteId, "pub-2");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a reconciliation evidence failure leaves the job open without reposting", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    const remote = new FakeRemote(path.join(root, "remote"));
    const sink = new FailingEvidenceSink(new FileEvidenceSink(path.join(root, "evidence")));
    const drain = createDrain({ remote, evidence: sink,
      paths: { workDir: path.join(root, "work") }, limits: { maxAttempts: 1 } });
    const id = drain.stage(intent);
    remote.publish({ key: id, intent });
    sink.failNext(1);
    assert.equal(drain.commit().complete, false);
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 0 });
    assert.equal(drain.commit().complete, true);
    assert.equal(remote.list().length, 1);
    assert.equal(evidenceAt(path.join(root, "evidence")).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a landed publish with failed evidence recovers after reopen without reposting", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    const remote = new FakeRemote(path.join(root, "remote"));
    const sink = new FailingEvidenceSink(new FileEvidenceSink(path.join(root, "evidence")));
    const deps = { remote, evidence: sink, paths: { workDir: path.join(root, "work") },
      limits: { maxAttempts: 1 } };
    let drain = createDrain(deps);
    const id = drain.stage(intent);
    sink.failNext(1);
    assert.equal(drain.commit().complete, false);
    assert.equal(drain.jobs()[0]?.state, "open");
    assert.equal(remote.list().length, 1);
    drain.close();
    drain = createDrain(deps);
    assert.equal(drain.plan().results[0]?.action, "finish");
    assert.equal(drain.commit().complete, true);
    assert.equal(drain.jobs()[0]?.remoteId, "pub-1");
    assert.equal(remote.list().length, 1);
    const records = evidenceAt(path.join(root, "evidence"));
    assert.equal(records.length, 1);
    assert.equal(records[0]?.kind, "reconciliation");
    assert.equal(records[0]?.jobId, id);
    assert.equal(drain.commit().complete, true);
    assert.equal(evidenceAt(path.join(root, "evidence")).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("failed attempts are evidenced and a spent budget stops without retrying", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    const remote = new FakeRemote(path.join(root, "remote"));
    const drain = createDrain({ remote, evidence: new FileEvidenceSink(path.join(root, "evidence")),
      paths: { workDir: path.join(root, "work") }, limits: { maxAttempts: 1 } });
    const id = drain.stage(intent);
    remote.failNext(1);
    assert.equal(drain.commit().complete, false);
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 1 });
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.equal(drain.commit().complete, false);
    assert.equal(drain.jobs()[0]?.state, "stopped");
    assert.equal(drain.plan().results[0]?.action, "stop");
    assert.equal(remote.list().length, 0);
    assert.equal(evidenceAt(path.join(root, "evidence")).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a staged intent survives reopen and publishes once with its returned id", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    const remote = new FakeRemote(path.join(root, "remote"));
    const deps = { remote, evidence: new FileEvidenceSink(path.join(root, "evidence")),
      paths: { workDir: path.join(root, "work") }, limits: { maxAttempts: 2 } };
    const first = createDrain(deps);
    const id = first.stage(intent);
    first.close();
    const second = createDrain(deps);
    assert.equal(second.commit().complete, true);
    assert.equal(second.jobs()[0]?.remoteId, "pub-1");
    assert.equal(second.commit().complete, true);
    assert.equal(remote.list().length, 1);
    const records = evidenceAt(path.join(root, "evidence"));
    assert.equal(records.length, 1);
    assert.deepEqual(records[0], {
      kind: "attempt", jobId: id, attempt: 1, outcome: "published", remoteId: "pub-1",
      response: { status: 201, requestId: "req-1", remaining: 4999 },
    });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
