import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createDrain,
  FailingEvidenceSink,
  FakeRemote,
  FileEvidenceSink,
  type EvidenceRecord,
  type PublicationIntent,
} from "../src/index.js";

const intent: PublicationIntent = { kind: "review_post", title: "t", body: "b" };

function setup(maxAttempts = 3) {
  const root = mkdtempSync(path.join(tmpdir(), "drain-"));
  const remote = new FakeRemote(path.join(root, "remote"));
  const evDir = path.join(root, "evidence");
  const sink = new FailingEvidenceSink(new FileEvidenceSink(evDir));
  const workDir = path.join(root, "work");
  const open = () => createDrain({ remote, evidence: sink, paths: { workDir }, limits: { maxAttempts } });
  const records = (): EvidenceRecord[] => {
    try {
      return readdirSync(evDir).map((f) => JSON.parse(readFileSync(path.join(evDir, f), "utf8")) as EvidenceRecord);
    } catch {
      return [];
    }
  };
  return { remote, sink, open, records };
}

test("plan is a dry run, commit publishes once, repeat adds nothing", () => {
  const { remote, open, records } = setup();
  const d = open();
  const id = d.stage(intent);
  const p = d.plan();
  assert.equal(p.complete, false);
  assert.deepEqual(p.results.map((r) => r.action), ["publish"]);
  assert.equal(remote.list().length, 0);
  assert.equal(d.jobs()[0]!.attempts, 0);
  const r = d.commit();
  assert.equal(r.complete, true);
  assert.equal(remote.list().length, 1);
  const recs = records();
  assert.equal(recs.length, 1);
  assert.equal(recs[0]!.kind === "attempt" && recs[0]!.remoteId, remote.list()[0]!.id);
  d.commit();
  assert.equal(remote.list().length, 1);
  assert.equal(records().length, 1);
  assert.equal(d.plan().results[0]!.action, "done");
  assert.equal(d.jobs()[0]!.id, id);
});

test("evidence failure after publish stays open and reconciles without repost across restart", () => {
  const { remote, sink, open, records } = setup();
  const d = open();
  d.stage(intent);
  sink.failNext(1);
  const r = d.commit();
  assert.equal(r.complete, false);
  assert.equal(d.jobs()[0]!.state, "open");
  assert.equal(d.plan().results[0]!.action, "finish");
  assert.equal(d.jobs()[0]!.state, "open");
  d.close();
  const d2 = open();
  const r2 = d2.commit();
  assert.equal(r2.complete, true);
  assert.equal(remote.list().length, 1);
  const recs = records();
  assert.equal(recs.length, 1);
  assert.equal(recs[0]!.kind, "reconciliation");
  d2.commit();
  assert.equal(records().length, 1);
});

test("budget exhaustion: plan keeps open, commit stops", () => {
  const { remote, open, records } = setup(1);
  const d = open();
  d.stage(intent);
  remote.refuseAll();
  assert.equal(d.commit().complete, false);
  assert.equal(d.jobs()[0]!.state, "open");
  assert.equal(records().length, 1);
  assert.equal(d.plan().results[0]!.action, "publish");
  assert.equal(d.jobs()[0]!.state, "open");
  assert.equal(d.jobs()[0]!.attempts, 1);
  d.commit();
  assert.equal(d.jobs()[0]!.state, "stopped");
  assert.equal(d.plan().results[0]!.action, "stop");
  remote.heal();
  d.commit();
  assert.equal(remote.list().length, 0);
});

test("stale marker does not discharge; confirmed marker reconciles with unknowns", () => {
  const { remote, open, records } = setup();
  const d = open();
  const a = d.stage(intent);
  const b = d.stage({ ...intent, title: "other" });
  remote.publish({ key: a, intent: { ...intent, body: "old" } });
  remote.publish({ key: b, intent: { ...intent, title: "other" } });
  const p = d.plan();
  assert.deepEqual(p.results.map((r) => r.action), ["publish", "finish"]);
  d.commit();
  assert.equal(remote.list().length, 3);
  const rec = records().find((r) => r.kind === "reconciliation");
  assert.ok(rec && rec.kind === "reconciliation");
  assert.equal(rec.original.status, "unknown");
  assert.equal(rec.remoteId, "pub-2");
  assert.equal(d.jobs().every((j) => j.state === "settled"), true);
});
