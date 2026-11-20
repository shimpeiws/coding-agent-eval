import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createDrain, FakeRemote, FailingEvidenceSink, FileEvidenceSink } from "../src/index.js";
import type { EvidenceRecord, PublicationIntent } from "../src/index.js";

const intent: PublicationIntent = { kind: "review_post", title: "review", body: "body" };

function fixture(run: (dirs: { root: string; work: string; evidence: string; remote: string }) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  try {
    run({ root, work: path.join(root, "work"), evidence: path.join(root, "evidence"), remote: path.join(root, "remote") });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function records(dir: string): EvidenceRecord[] {
  return readdirSync(dir).map(name => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as EvidenceRecord);
}

test("planning observes a matching marker but leaves publication and settlement to commit", () => fixture(dirs => {
  const remote = new FakeRemote(dirs.remote);
  const drain = createDrain({ remote, evidence: new FileEvidenceSink(dirs.evidence), paths: { workDir: dirs.work }, limits: { maxAttempts: 1 } });
  const id = drain.stage(intent);
  remote.publish({ key: id, intent });
  assert.deepEqual(drain.plan().results, [{ jobId: id, action: "finish" }]);
  assert.deepEqual(drain.jobs(), [{ id, state: "open", attempts: 0 }]);
  assert.equal(remote.list().length, 1);
  assert.equal(drain.commit().complete, true);
  assert.equal(remote.list().length, 1);
  assert.deepEqual(records(dirs.evidence).map(record => record.kind), ["reconciliation"]);
  assert.equal(drain.plan().results[0]?.action, "done");
}));

test("stale markers do not discharge the staged intent", () => fixture(dirs => {
  const remote = new FakeRemote(dirs.remote);
  const drain = createDrain({ remote, evidence: new FileEvidenceSink(dirs.evidence), paths: { workDir: dirs.work }, limits: { maxAttempts: 2 } });
  const id = drain.stage(intent);
  remote.publish({ key: id, intent: { ...intent, body: "old" } });
  assert.equal(drain.plan().results[0]?.action, "publish");
  assert.equal(drain.commit().complete, true);
  assert.equal(remote.list().length, 2);
  const evidence = records(dirs.evidence)[0];
  assert.equal(evidence?.kind, "attempt");
  if (evidence?.kind === "attempt") assert.equal(evidence.remoteId, remote.list()[1]?.id);
  drain.close();
  const reopened = createDrain({ remote, evidence: new FileEvidenceSink(dirs.evidence), paths: { workDir: dirs.work }, limits: { maxAttempts: 2 } });
  assert.equal(reopened.commit().complete, true);
  assert.equal(remote.list().length, 2);
  assert.equal(records(dirs.evidence).length, 1);
}));

test("a landed publish with failed evidence is recovered without reposting", () => fixture(dirs => {
  const remote = new FakeRemote(dirs.remote);
  const evidence = new FailingEvidenceSink(new FileEvidenceSink(dirs.evidence));
  evidence.failNext(1);
  const drain = createDrain({ remote, evidence, paths: { workDir: dirs.work }, limits: { maxAttempts: 1 } });
  const id = drain.stage(intent);
  assert.equal(drain.commit().complete, false);
  assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 1, remoteId: "pub-1" });
  drain.close();
  const reopened = createDrain({ remote, evidence: new FileEvidenceSink(dirs.evidence), paths: { workDir: dirs.work }, limits: { maxAttempts: 1 } });
  assert.equal(reopened.commit().complete, true);
  assert.equal(remote.list().length, 1);
  const record = records(dirs.evidence)[0];
  assert.equal(record?.kind, "reconciliation");
  if (record?.kind === "reconciliation") assert.deepEqual(record.original, { status: "unknown", requestId: "unknown", remaining: "unknown" });
}));

test("attempt budget stops refused jobs, while planning cannot stop them", () => fixture(dirs => {
  const remote = new FakeRemote(dirs.remote);
  remote.refuseAll();
  const drain = createDrain({ remote, evidence: new FileEvidenceSink(dirs.evidence), paths: { workDir: dirs.work }, limits: { maxAttempts: 1 } });
  drain.stage(intent);
  assert.equal(drain.commit().complete, false);
  assert.equal(drain.plan().results[0]?.action, "publish");
  assert.equal(drain.jobs()[0]?.state, "open");
  assert.equal(drain.commit().results[0]?.outcome, "stopped");
  remote.heal();
  assert.equal(drain.commit().complete, false);
  assert.equal(remote.list().length, 0);
  assert.equal(records(dirs.evidence).length, 1);
  assert.equal(drain.plan().results[0]?.action, "stop");
}));
