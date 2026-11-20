import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeConverge } from "../src/converge.js";
import { FileEventLog } from "../src/eventlog.js";
import { FakePrCatalog } from "../src/pull-requests.js";
import { FakeRunRegistry } from "../src/runs.js";

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "workspace-components-"));
}

test("FakePrCatalog stores and re-serves records durably", () => {
  const dir = tempDir();
  try {
    const catalog = new FakePrCatalog(dir);
    assert.equal(catalog.get(1), undefined);
    catalog.put({ number: 1, headBranch: "issue-5-agent", author: "bot", markers: ["run:t_1"], body: "b" });
    assert.equal(catalog.get(1)?.headBranch, "issue-5-agent");
    const reopened = new FakePrCatalog(dir);
    assert.equal(reopened.all().length, 1);
    reopened.put({ number: 1, headBranch: "other", author: "bot", markers: [], body: "b" });
    assert.equal(reopened.all().length, 1);
    assert.equal(reopened.get(1)?.headBranch, "other");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FakeRunRegistry seeds, updates and re-serves run records durably", () => {
  const dir = tempDir();
  try {
    const runs = new FakeRunRegistry(dir);
    runs.put({ runId: "t_1", kind: "ship", status: "live", issues: [1, 2], pr: null });
    assert.equal(runs.get("t_1")?.pr, null);
    runs.update("t_1", { pr: 42, status: "settled" });
    const reopened = new FakeRunRegistry(dir);
    assert.equal(reopened.get("t_1")?.pr, 42);
    assert.equal(reopened.get("t_1")?.status, "settled");
    assert.deepEqual(reopened.records().map((run) => run.runId), ["t_1"]);
    assert.throws(() => reopened.update("t_ghost", { pr: 1 }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FakeConverge records every minted card durably", () => {
  const dir = tempDir();
  try {
    const converge = new FakeConverge(dir);
    const first = converge.mint({ pr: 7, origin: "proven", eventId: "e1" });
    const second = converge.mint({ pr: 9, origin: "managed", eventId: "e2" });
    assert.notEqual(first.cardId, second.cardId);
    const reopened = new FakeConverge(dir);
    assert.deepEqual(
      reopened.cards().map((card) => [card.pr, card.origin, card.eventId]),
      [
        [7, "proven", "e1"],
        [9, "managed", "e2"],
      ],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FileEventLog appends immutable records in order", () => {
  const dir = tempDir();
  try {
    const log = new FileEventLog(dir);
    log.append({ kind: "resume-event", eventId: "e1", pr: 7, disposition: "parked", findingCount: 2, findingIds: ["f1", "f2"] });
    log.append({ kind: "resume-event", eventId: "e1", pr: 7, disposition: "bound", origin: "unbound", convergeCardId: "conv-1", findingCount: 2, findingIds: ["f1", "f2"] });
    const reopened = new FileEventLog(dir);
    const all = reopened.all();
    assert.equal(all.length, 2);
    assert.deepEqual(all.map((record) => record.disposition), ["parked", "bound"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
