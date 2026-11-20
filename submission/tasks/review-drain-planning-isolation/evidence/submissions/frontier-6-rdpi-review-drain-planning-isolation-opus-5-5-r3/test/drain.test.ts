import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createDrain, FailingEvidenceSink, FakeRemote, FileEvidenceSink } from "../src/index.js";
import type { EvidenceRecord } from "../src/index.js";

const INTENT = { kind: "review_post" as const, title: "t", body: "b" };

function setup(maxAttempts = 3) {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  const remoteDir = path.join(root, "remote");
  const evidenceDir = path.join(root, "evidence");
  const workDir = path.join(root, "work");
  const remote = new FakeRemote(remoteDir);
  const sink = new FailingEvidenceSink(new FileEvidenceSink(evidenceDir));
  const open = (max = maxAttempts) =>
    createDrain({ remote, evidence: sink, paths: { workDir }, limits: { maxAttempts: max } });
  const records = (): EvidenceRecord[] => {
    try {
      return readdirSync(evidenceDir).map((f) => JSON.parse(readFileSync(path.join(evidenceDir, f), "utf8")));
    } catch { return []; }
  };
  return { root, remote, sink, open, records, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("commit publishes once with attempt evidence; repeat adds nothing", () => {
  const s = setup();
  try {
    const drain = s.open();
    const id = drain.stage(INTENT);
    const report = drain.commit();
    assert.equal(report.complete, true);
    const [job] = drain.jobs();
    assert.equal(job?.state, "settled");
    assert.equal(job?.remoteId, "pub-1");
    const recs = s.records();
    assert.equal(recs.length, 1);
    assert.deepEqual(recs[0], {
      kind: "attempt", jobId: id, attempt: 1, outcome: "published", remoteId: "pub-1",
      response: { status: 201, requestId: "req-1", remaining: 4999 },
    });
    assert.equal(drain.commit().complete, true);
    assert.equal(s.remote.list().length, 1);
    assert.equal(s.records().length, 1);
  } finally { s.cleanup(); }
});

test("plan never publishes or transitions remote-bound jobs", () => {
  const s = setup(1);
  try {
    const drain = s.open();
    const a = drain.stage(INTENT);
    const b = drain.stage(INTENT);
    s.remote.publish({ key: b, intent: { ...INTENT, body: "stale" } });
    const plan = drain.plan();
    assert.equal(plan.complete, false);
    assert.deepEqual(plan.results.map((r) => r.action), ["publish", "publish"]);
    assert.equal(s.remote.list().length, 1);
    assert.equal(s.records().length, 0);
    assert.ok(drain.jobs().every((j) => j.state === "open" && j.attempts === 0));
    drain.commit();
    assert.equal(s.remote.list().filter((r) => r.key === b).length, 2, "stale marker forces own publish");
    assert.equal(drain.jobs().find((j) => j.id === a)?.state, "settled");
  } finally { s.cleanup(); }
});

test("plan reports finish for marker-discharged jobs; commit reconciles with unknowns", () => {
  const s = setup();
  try {
    const drain = s.open();
    const id = drain.stage(INTENT);
    s.remote.publish({ key: id, intent: INTENT });
    assert.equal(drain.plan().results[0]?.action, "finish");
    const report = drain.commit();
    assert.equal(report.results[0]?.outcome, "recovered");
    assert.equal(s.remote.list().length, 1, "never reposts");
    assert.deepEqual(s.records(), [{
      kind: "reconciliation", jobId: id, remoteId: "pub-1", confirmed: { id: "pub-1", seq: 1 },
      original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
    }]);
    assert.equal(drain.jobs()[0]?.attempts, 0);
    assert.equal(drain.plan().results[0]?.action, "done");
  } finally { s.cleanup(); }
});

test("landed publish with failed evidence stays open and reconciles across restart", () => {
  const s = setup();
  try {
    const drain = s.open();
    const id = drain.stage(INTENT);
    s.sink.failNext(1);
    const report = drain.commit();
    assert.equal(report.complete, false);
    assert.equal(drain.jobs()[0]?.state, "open");
    drain.close();
    const reopened = s.open();
    assert.equal(reopened.plan().results[0]?.action, "finish");
    assert.equal(reopened.commit().complete, true);
    assert.equal(s.remote.list().length, 1);
    const recs = s.records();
    assert.equal(recs.length, 1);
    assert.deepEqual(recs[0], {
      kind: "reconciliation", jobId: id, remoteId: "pub-1", confirmed: { id: "pub-1", seq: 1 },
      original: { status: 201, requestId: "req-1", remaining: 4999 },
    });
  } finally { s.cleanup(); }
});

test("budget exhaustion stops the job; plan keeps exhausted open jobs open", () => {
  const s = setup(2);
  try {
    const drain = s.open();
    drain.stage(INTENT);
    s.remote.refuseAll();
    drain.commit();
    assert.equal(drain.jobs()[0]?.state, "open");
    const report = drain.commit();
    assert.equal(report.complete, false);
    assert.equal(drain.jobs()[0]?.state, "stopped");
    assert.equal(drain.jobs()[0]?.attempts, 2);
    assert.equal(s.records().filter((r) => r.kind === "attempt" && r.outcome === "failed").length, 2);
    s.remote.heal();
    drain.commit();
    assert.equal(drain.jobs()[0]?.attempts, 2, "stopped never retries");
    assert.equal(drain.plan().results[0]?.action, "stop");
    drain.close();

    // Reopen with a smaller budget: an open job with exhausted budget stays open under plan.
    const t = setup(1);
    try {
      const d = t.open(2);
      d.stage(INTENT);
      t.remote.failNext(1);
      d.commit();
      d.close();
      const d2 = t.open(1);
      assert.equal(d2.plan().results[0]?.action, "publish");
      assert.equal(d2.jobs()[0]?.state, "open");
      d2.commit();
      assert.equal(d2.jobs()[0]?.state, "stopped");
      assert.equal(t.remote.list().length, 0);
    } finally { t.cleanup(); }
  } finally { s.cleanup(); }
});

test("staged jobs survive restart and publish exactly once", () => {
  const s = setup();
  try {
    const d1 = s.open();
    d1.stage(INTENT);
    d1.stage({ ...INTENT, title: "two" });
    d1.close();
    const d2 = s.open();
    assert.equal(d2.commit().complete, true);
    d2.close();
    const d3 = s.open();
    assert.equal(d3.commit().complete, true);
    assert.equal(s.remote.list().length, 2);
    assert.equal(s.records().length, 2);
  } finally { s.cleanup(); }
});
