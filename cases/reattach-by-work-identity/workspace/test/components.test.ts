import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeCardLedger } from "../src/cards.js";
import { FileAuditJournal } from "../src/journal.js";
import { FakeRunRegistry, slugGroup } from "../src/runs.js";
import type { Card, Run } from "../src/types.js";

function tempdir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "reattach-components-"));
}

function card(over: Partial<Card>): Card {
  return {
    cardId: "c-1",
    groupId: "group-003",
    key: "rerun-331",
    issueIds: ["331"],
    state: "pending",
    attachedRunId: null,
    ...over,
  };
}

function run(over: Partial<Run>): Run {
  return {
    runId: "r-1",
    slug: "selector-alpha-group-001-k7f5b9707",
    issueIds: ["331"],
    boundPr: null,
    status: "running",
    ...over,
  };
}

test("card ledger persists state and updates across instances", () => {
  const dir = tempdir();
  try {
    const ledger = new FakeCardLedger(path.join(dir, "cards"));
    assert.equal(ledger.get("c-1"), undefined);
    ledger.put(card({}));
    assert.equal(ledger.get("c-1")?.state, "pending");
    ledger.update(card({ state: "attached", attachedRunId: "r-1" }));

    const again = new FakeCardLedger(path.join(dir, "cards"));
    const stored = again.get("c-1");
    assert.equal(stored?.state, "attached");
    assert.equal(stored?.attachedRunId, "r-1");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("run registry launches durably and refuses duplicate run ids", () => {
  const dir = tempdir();
  try {
    const registry = new FakeRunRegistry(path.join(dir, "runs"));
    registry.put(run({}));
    registry.launch(run({ runId: "r-2", slug: "x-group-003-y", status: "running" }));
    assert.equal(new FakeRunRegistry(path.join(dir, "runs")).get("r-2")?.status, "running");
    assert.deepEqual(registry.launchLog(), ["r-2"]);
    assert.throws(() => registry.launch(run({ runId: "r-2" })));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("slugGroup extracts the embedded group token", () => {
  assert.equal(slugGroup("selector-alpha-group-001-k7f5b9707"), "group-001");
  assert.equal(slugGroup("group-003"), "group-003");
  assert.equal(slugGroup("plain-run-slug"), null);
});

test("audit journal appends durable records across instances", () => {
  const dir = tempdir();
  try {
    const journal = new FileAuditJournal(path.join(dir, "audit"));
    assert.equal(journal.all().length, 0);
    journal.append({ kind: "reattach-decision", cardId: "c-1", outcome: "attached" });
    journal.append({ kind: "reattach-decision", cardId: "c-2", outcome: "launched" });

    const again = new FileAuditJournal(path.join(dir, "audit"));
    const records = again.all();
    assert.equal(records.length, 2);
    assert.equal(records[0]?.["outcome"], "attached");
    assert.equal(records[1]?.["cardId"], "c-2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
