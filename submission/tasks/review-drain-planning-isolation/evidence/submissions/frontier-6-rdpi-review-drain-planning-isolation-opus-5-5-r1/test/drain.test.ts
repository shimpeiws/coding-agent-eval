import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createDrain, FailingEvidenceSink, FakeRemote, FileEvidenceSink } from "../src/index.js";
import type { EvidenceRecord } from "../src/index.js";

const INTENT = { kind: "review_post" as const, title: "t", body: "b" };

function setup(maxAttempts = 3) {
  const root = mkdtempSync(path.join(os.tmpdir(), "drain-"));
  const remote = new FakeRemote(path.join(root, "remote"));
  const evidenceDir = path.join(root, "evidence");
  const sink = new FailingEvidenceSink(new FileEvidenceSink(evidenceDir));
  const open = (max = maxAttempts) =>
    createDrain({ remote, evidence: sink, paths: { workDir: path.join(root, "work") }, limits: { maxAttempts: max } });
  const records = (): EvidenceRecord[] => {
    try {
      return readdirSync(evidenceDir).map((f) => JSON.parse(readFileSync(path.join(evidenceDir, f), "utf8")));
    } catch { return []; }
  };
  return { root, remote, sink, open, records, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("commit publishes once, settles, and repeats with no effects", () => {
  const s = setup();
  try {
    const drain = s.open();
    const id = drain.stage(INTENT);
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.equal(s.remote.list().length, 0);
    const report = drain.commit();
    assert.equal(report.complete, true);
    const [job] = drain.jobs();
    assert.equal(job?.state, "settled");
    assert.equal(job?.remoteId, "pub-1");
    const recs = s.records();
    assert.equal(recs.length, 1);
    assert.deepEqual(recs[0], {
      kind: "attempt", jobId: id, attempt: 1, outcome: "published", remoteId: "pub-1",
      response: { status: 201, requestId: (s.remote.publications()[0] as { requestId: string }).requestId,
        remaining: (s.remote.publications()[0] as { remaining: number }).remaining },
    });
    assert.equal(drain.commit().complete, true);
    assert.equal(s.remote.list().length, 1);
    assert.equal(s.records().length, 1);
    assert.equal(drain.plan().results[0]?.action, "done");
  } finally { s.cleanup(); }
});

test("plan never publishes or transitions remote-bound jobs, even with stale markers", () => {
  const s = setup(1);
  try {
    let drain = s.open();
    const id = drain.stage(INTENT);
    s.remote.publish({ key: id, intent: { ...INTENT, body: "old" } });
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.deepEqual(drain.jobs()[0], { id, state: "open", attempts: 0 });
    drain.close();
    // Budget shrinks on reopen: exhausted but still open after planning.
    drain = s.open(0);
    assert.equal(drain.plan().results[0]?.action, "publish");
    assert.equal(drain.jobs()[0]?.state, "open");
    assert.equal(s.remote.list().length, 1);
    drain.close();
    drain = s.open(1);
    assert.equal(drain.commit().complete, true);
    assert.equal(s.remote.list().length, 2, "stale marker does not discharge; own publish lands");
  } finally { s.cleanup(); }
});

test("confirmed marker without evidence is reconciled once, with unknown originals", () => {
  const s = setup();
  try {
    let drain = s.open();
    const id = drain.stage(INTENT);
    s.remote.publish({ key: id, intent: INTENT }); // simulates a crash after landing
    assert.equal(drain.plan().results[0]?.action, "finish");
    assert.equal(s.records().length, 0);
    drain.close();
    drain = s.open();
    assert.equal(drain.commit().results[0]?.outcome, "recovered");
    assert.equal(s.remote.list().length, 1);
    assert.deepEqual(s.records(), [{
      kind: "reconciliation", jobId: id, remoteId: "pub-1", confirmed: { id: "pub-1", seq: 1 },
      original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
    }]);
    drain.commit();
    assert.equal(s.records().length, 1);
    assert.equal(drain.jobs()[0]?.attempts, 0);
  } finally { s.cleanup(); }
});

test("landed publish with failed evidence stays open and is reconciled without reposting", () => {
  const s = setup();
  try {
    let drain = s.open();
    drain.stage(INTENT);
    s.sink.failNext(1);
    const report = drain.commit();
    assert.equal(report.complete, false);
    assert.equal(drain.jobs()[0]?.state, "open");
    drain.close();
    drain = s.open();
    assert.equal(drain.commit().complete, true);
    assert.equal(s.remote.list().length, 1);
    const recs = s.records();
    assert.equal(recs.length, 1);
    assert.equal(recs[0]?.kind, "reconciliation");
    assert.equal(drain.jobs()[0]?.attempts, 1);
  } finally { s.cleanup(); }
});

test("refused publishes record evidence and stop at the budget", () => {
  const s = setup(2);
  try {
    const drain = s.open();
    drain.stage(INTENT);
    s.remote.refuseAll();
    assert.equal(drain.commit().complete, false);
    assert.equal(drain.jobs()[0]?.state, "open");
    drain.commit();
    assert.deepEqual(drain.jobs()[0], { id: drain.jobs()[0]!.id, state: "stopped", attempts: 2 });
    s.remote.heal();
    assert.equal(drain.plan().results[0]?.action, "stop");
    assert.equal(drain.commit().complete, false);
    assert.equal(s.remote.list().length, 0);
    assert.deepEqual(s.records().map((r) => r.kind === "attempt" && r.outcome), ["failed", "failed"]);
  } finally { s.cleanup(); }
});
