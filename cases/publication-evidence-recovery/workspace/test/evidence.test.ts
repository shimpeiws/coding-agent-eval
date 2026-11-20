import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { EvidenceWriteError, FailingEvidenceSink, FileEvidenceSink } from "../src/evidence.js";
import type { AttemptEvidence } from "../src/types.js";

const RECORD: AttemptEvidence = {
  kind: "attempt",
  jobId: "job-1",
  attempt: 1,
  outcome: "published",
  remoteId: "pub-1",
  response: { status: 201, requestId: "req-1", remaining: 4999 },
};

function withDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(tmpdir(), "per-evidence-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("writes one immutable JSON file per record", () => {
  withDir((dir) => {
    const sink = new FileEvidenceSink(dir);
    const first = sink.write(RECORD);
    const second = sink.write({ ...RECORD, attempt: 2 });
    assert.notEqual(first, second);
    const files = readdirSync(dir);
    assert.equal(files.length, 2);
    const parsed = JSON.parse(readFileSync(path.join(dir, first), "utf8")) as AttemptEvidence;
    assert.equal(parsed.kind, "attempt");
    assert.equal(parsed.jobId, "job-1");
  });
});

test("FailingEvidenceSink fails deterministically then delegates", () => {
  withDir((dir) => {
    const sink = new FailingEvidenceSink(new FileEvidenceSink(dir));
    sink.failNext(1);
    assert.throws(() => sink.write(RECORD), (error: unknown) => error instanceof EvidenceWriteError);
    assert.equal(readdirSync(dir).length, 0);
    sink.write(RECORD);
    assert.equal(readdirSync(dir).length, 1);
  });
});
