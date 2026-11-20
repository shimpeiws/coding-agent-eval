import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FileAuditJournal } from "../src/journal.js";
import { FakeContainerProbe } from "../src/probes.js";
import { FakeRunLedger } from "../src/runs.js";
import type { RemoteRun } from "../src/types.js";

function tempdir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "recollect-components-"));
}

function run(over: Partial<RemoteRun>): RemoteRun {
  return {
    runId: "r-1",
    state: "quarantined",
    containerId: "ctr-1",
    collectBudget: 3,
    promotedAt: null,
    ...over,
  };
}

test("run ledger persists state and updates across instances", () => {
  const dir = tempdir();
  try {
    const ledger = new FakeRunLedger(path.join(dir, "runs"));
    assert.equal(ledger.get("r-1"), undefined);
    ledger.put(run({}));
    assert.equal(ledger.get("r-1")?.state, "quarantined");
    ledger.update({ ...run({}), state: "recollecting", collectBudget: 10, promotedAt: "t" });

    const again = new FakeRunLedger(path.join(dir, "runs"));
    const stored = again.get("r-1");
    assert.equal(stored?.state, "recollecting");
    assert.equal(stored?.collectBudget, 10);
    assert.equal(stored?.promotedAt, "t");
    assert.equal(ledger.discardLog().length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("discard is durable and observable", () => {
  const dir = tempdir();
  try {
    const ledger = new FakeRunLedger(path.join(dir, "runs"));
    ledger.put(run({}));
    ledger.discard("r-1");
    assert.equal(new FakeRunLedger(path.join(dir, "runs")).get("r-1")?.state, "discarded");
    assert.deepEqual(ledger.discardLog(), ["r-1"]);
    assert.throws(() => ledger.discard("r-none"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("probe returns seeded answers, logs every call, and vanishes after the bound", () => {
  const dir = tempdir();
  try {
    const probe = new FakeContainerProbe(path.join(dir, "probe"));
    probe.put("ctr-ok", { answer: "present" });
    probe.put("ctr-gone", { answer: "missing" });
    probe.put("ctr-flaky", { answer: "present", vanishAfter: 1 });

    assert.equal(probe.probe("ctr-ok"), "present");
    assert.equal(probe.probe("ctr-gone"), "missing");
    assert.equal(probe.probe("ctr-none"), "unknown");
    assert.equal(probe.probe("ctr-flaky"), "present");
    assert.equal(probe.probe("ctr-flaky"), "missing");
    assert.equal(probe.probe("ctr-flaky"), "missing");

    const again = new FakeContainerProbe(path.join(dir, "probe"));
    assert.deepEqual(
      again.probeLog().map((entry) => `${entry.containerId}:${entry.answer}`),
      ["ctr-ok:present", "ctr-gone:missing", "ctr-none:unknown", "ctr-flaky:present", "ctr-flaky:missing", "ctr-flaky:missing"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("audit journal appends durable records across instances", () => {
  const dir = tempdir();
  try {
    const journal = new FileAuditJournal(path.join(dir, "audit"));
    assert.equal(journal.all().length, 0);
    journal.append({ kind: "recollect-decision", runId: "r-1", outcome: "refused" });
    journal.append({ kind: "recollect-decision", runId: "r-2", outcome: "recollected" });

    const again = new FileAuditJournal(path.join(dir, "audit"));
    const records = again.all();
    assert.equal(records.length, 2);
    assert.equal(records[0]?.["outcome"], "refused");
    assert.equal(records[1]?.["runId"], "r-2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
