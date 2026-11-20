import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  CardLedger,
  CapabilityCatalog,
  EventLog,
  InjectedStoreError,
  OwnershipRegistry,
  RecoveryJournal,
  RunLedger,
} from "../src/index.js";
import type { Card, RunRecord } from "../src/index.js";

function tmpdirPath(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function card(overrides: Partial<Card> = {}): Card {
  return {
    cardId: "card-1",
    title: "sample",
    status: "triage",
    assignee: "lane:search",
    requestBinding: "req-1",
    requiredCapabilities: ["cap:exec"],
    revision: 0,
    ...overrides,
  };
}

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  return { runId: "run-1", cardId: "card-1", actor: "lane:search", state: "dead", ...overrides };
}

test("CardLedger persists cards and assigns revisions", () => {
  const dir = tmpdirPath("cards-");
  try {
    const ledger = new CardLedger(dir);
    ledger.put(card());
    assert.equal(ledger.get("card-1")?.revision, 1);
    ledger.put(card({ status: "ready" }));
    assert.equal(ledger.get("card-1")?.revision, 2);
    assert.equal(new CardLedger(dir).list().length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CardLedger transact writes only when fn returns a card", () => {
  const dir = tmpdirPath("cards-");
  try {
    const ledger = new CardLedger(dir);
    ledger.put(card());
    assert.equal(ledger.transact("card-1", () => null), null);
    assert.equal(ledger.get("card-1")?.revision, 1);
    const stored = ledger.transact("card-1", (current) => ({ ...current!, status: "ready" }));
    assert.equal(stored?.status, "ready");
    assert.equal(stored?.revision, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CardLedger edges are added, listed and removed", () => {
  const dir = tmpdirPath("cards-");
  try {
    const ledger = new CardLedger(dir);
    const edge = ledger.addEdge("card-1", "card-2", "decomposes");
    assert.equal(edge.edgeId, "edge-1");
    ledger.putEdge({ edgeId: "edge-9", from: "card-1", to: "card-3", kind: "depends" });
    assert.equal(ledger.edges().length, 2);
    assert.equal(ledger.removeEdge("edge-1"), true);
    assert.equal(ledger.removeEdge("edge-1"), false);
    assert.deepEqual(ledger.edges(), [{ edgeId: "edge-9", from: "card-1", to: "card-3", kind: "depends" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("OwnershipRegistry transfer bumps revision and records an event", () => {
  const dir = tmpdirPath("own-");
  const eventDir = tmpdirPath("events-");
  try {
    const events = new EventLog(eventDir);
    const registry = new OwnershipRegistry(dir, events);
    registry.put({ cardId: "card-1", owner: "lane:search", revision: 5 });
    const moved = registry.transfer("card-1", "lane:ops", "operator", 5);
    assert.equal(moved?.owner, "lane:ops");
    assert.equal(moved?.revision, 6);
    assert.equal(registry.transfer("card-1", "lane:x", "operator", 5), undefined);
    const log = events.all();
    assert.equal(log.length, 1);
    assert.equal(log[0]?.kind, "transferred");
    assert.equal(log[0]?.actor, "operator");
    assert.equal(new OwnershipRegistry(dir, events).get("card-1")?.revision, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(eventDir, { recursive: true, force: true });
  }
});

test("CapabilityCatalog returns seeded sets and empty for unknown lanes", () => {
  const dir = tmpdirPath("caps-");
  try {
    const catalog = new CapabilityCatalog(dir);
    catalog.put("lane:search", ["cap:exec"]);
    assert.deepEqual(catalog.capabilities("lane:search"), ["cap:exec"]);
    assert.deepEqual(new CapabilityCatalog(dir).capabilities("lane:nobody"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RunLedger persists runs per card", () => {
  const dir = tmpdirPath("runs-");
  try {
    const ledger = new RunLedger(dir);
    ledger.put(run());
    ledger.put(run({ runId: "run-2", cardId: "card-2", state: "live" }));
    assert.deepEqual(
      ledger.forCard("card-1").map((entry) => entry.runId),
      ["run-1"],
    );
    assert.equal(new RunLedger(dir).list().length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("EventLog and RecoveryJournal append durably in order", () => {
  const eventDir = tmpdirPath("events-");
  const journalDir = tmpdirPath("journal-");
  try {
    const events = new EventLog(eventDir);
    assert.equal(events.append({ kind: "edited", cardId: "card-1", actor: "operator" }), 1);
    assert.equal(events.append({ kind: "unlinked", cardId: "card-1", actor: null }), 2);
    assert.equal(new EventLog(eventDir).all().length, 2);

    const journal = new RecoveryJournal(journalDir);
    journal.append({ kind: "intent", incidentId: "inc-1", cardId: "card-1", ops: [] });
    journal.append({
      kind: "confirmed",
      incidentId: "inc-1",
      cardId: "card-1",
      op: { op: "unlink", edgeId: "edge-1" },
    });
    assert.equal(new RecoveryJournal(journalDir).all().length, 2);
  } finally {
    rmSync(eventDir, { recursive: true, force: true });
    rmSync(journalDir, { recursive: true, force: true });
  }
});

test("injected write faults fail the write and hooks observe positions", () => {
  const dir = tmpdirPath("cards-");
  try {
    const positions: string[] = [];
    let failures = 1;
    const ledger = new CardLedger(dir, {
      beforeWrite: (store, op) => positions.push(`${store}.${op}`),
      failWrite: (store, op) => {
        if (store === "cards" && op === "put" && failures > 0) {
          failures -= 1;
          return true;
        }
        return false;
      },
    });
    assert.throws(() => ledger.put(card()), InjectedStoreError);
    ledger.put(card());
    // failWrite throws before the write starts, so only the real write
    // is observed by beforeWrite.
    assert.deepEqual(positions, ["cards.put"]);
    assert.equal(ledger.get("card-1")?.revision, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
