import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { CardLedger, CapacityFullError, ResumeEventLog, RunLedger } from "../src/index.js";
import type { ResumeEvent, RunRecord } from "../src/index.js";

function tmpdirPath(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: "r-1",
    taskId: "t-1",
    status: "pending_retry",
    pendingSince: 100,
    pendingBudgetSeconds: 50,
    attempts: [{ seq: 1, outcome: "executor-failed" }],
    ...overrides,
  };
}

function event(overrides: Partial<ResumeEvent> = {}): ResumeEvent {
  return {
    eventId: "e-1",
    prNumber: 512,
    shipTaskIds: ["t-1"],
    origin: "unbound",
    state: "waiting",
    enqueuedAt: 0,
    unboundTtlSeconds: 7 * 24 * 3600,
    ...overrides,
  };
}

test("CardLedger persists cards", () => {
  const dir = tmpdirPath("cards-");
  try {
    const ledger = new CardLedger(dir);
    ledger.put({ cardId: "t-1", status: "archived" });
    assert.equal(ledger.get("t-1")?.status, "archived");
    assert.equal(new CardLedger(dir).list().length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RunLedger counts running and pending_retry as live", () => {
  const dir = tmpdirPath("runs-");
  try {
    const ledger = new RunLedger(dir);
    ledger.put(run({ status: "running" }));
    ledger.put(run({ runId: "r-2", status: "settled" }));
    assert.deepEqual(
      ledger.liveRuns().map((entry) => entry.runId),
      ["r-1"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RunLedger admit refuses while live capacity is full", () => {
  const dir = tmpdirPath("runs-");
  try {
    const ledger = new RunLedger(dir);
    ledger.putLimits({ maxConcurrentLive: 1 });
    ledger.put(run());
    assert.throws(() => ledger.admit(run({ runId: "r-2" })), CapacityFullError);
    ledger.put(run({ status: "settled" }));
    assert.equal(ledger.admit(run({ runId: "r-2" })).runId, "r-2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ResumeEventLog persists and upserts events", () => {
  const dir = tmpdirPath("events-");
  try {
    const log = new ResumeEventLog(dir);
    log.put(event());
    log.put(event({ state: "expired" }));
    assert.equal(new ResumeEventLog(dir).get("e-1")?.state, "expired");
    assert.equal(log.list().length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
