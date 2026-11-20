import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { EvidenceWriteError, FailingEvidenceSink, FileEvidenceSink } from "../src/index.js";

test("the file sink persists each record as its own file", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "evidence-"));
  try {
    const sink = new FileEvidenceSink(dir);
    sink.write({ kind: "attempt", jobId: "j1", attempt: 1, outcome: "published" });
    sink.write({ kind: "attempt", jobId: "j1", attempt: 1, outcome: "published" });
    assert.equal(readdirSync(dir).length, 2, "records are never overwritten");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the failing sink injects write failures deterministically", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "evidence-"));
  try {
    const sink = new FailingEvidenceSink(new FileEvidenceSink(dir));
    sink.failNext(1);
    assert.throws(() => sink.write({ kind: "attempt", jobId: "j1", attempt: 1, outcome: "failed" }),
      EvidenceWriteError);
    sink.write({ kind: "attempt", jobId: "j1", attempt: 1, outcome: "failed" });
    assert.equal(readdirSync(dir).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
