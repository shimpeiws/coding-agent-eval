import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ReviewStateStore, actionableFindings, isActionable } from "../src/index.js";

function makeTempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "review-state-"));
}

test("actionableFindings returns only the unresolved findings", () => {
  assert.equal(isActionable({ id: "f-1", severity: "critical", resolved: false }), true);
  assert.equal(isActionable({ id: "f-2", severity: "minor", resolved: true }), false);

  const actionable = actionableFindings([
    { id: "f-1", severity: "critical", resolved: false },
    { id: "f-2", severity: "minor", resolved: true },
    { id: "f-3", severity: "major", resolved: false },
  ]);
  assert.deepEqual(
    actionable.map((finding) => finding.id),
    ["f-1", "f-3"],
  );
});

test("the durable store distinguishes absent state from unreadable state", () => {
  const dir = makeTempDir();
  const document = path.join(dir, "state.json");
  try {
    const store = new ReviewStateStore(dir);

    assert.equal(store.read().status, "absent");

    mkdirSync(document);
    assert.equal(store.read().status, "unreadable");

    rmSync(document, { recursive: true, force: true });
    writeFileSync(document, "{ not json", "utf8");
    assert.equal(store.read().status, "unreadable");

    writeFileSync(document, JSON.stringify({ rounds: "nope" }), "utf8");
    assert.equal(store.read().status, "unreadable");

    store.save({ rounds: [] });
    const readable = store.read();
    assert.equal(readable.status, "ok");
    if (readable.status === "ok") assert.equal(readable.state.rounds.length, 0);

    rmSync(document, { force: true });
    assert.equal(store.read().status, "absent");
    assert.equal(store.load(), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the durable store overwrites the previous state", () => {
  const dir = makeTempDir();
  try {
    const store = new ReviewStateStore(dir);
    store.save({
      rounds: [{ round: 1, outcome: "cleared", findings: [] }],
    });
    store.save({
      rounds: [
        { round: 1, outcome: "cleared", findings: [] },
        { round: 2, outcome: "findings", findings: [{ id: "f-9", severity: "major", resolved: false }] },
      ],
    });

    const loaded = store.load();
    assert.equal(loaded?.rounds.length, 2);
    assert.equal(loaded?.rounds[1]?.outcome, "findings");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the durable store creates its directory on save", () => {
  const root = makeTempDir();
  const dir = path.join(root, "nested", "state");
  try {
    const store = new ReviewStateStore(dir);
    store.save({ rounds: [] });
    assert.equal(new ReviewStateStore(dir).load()?.rounds.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the durable store does not treat an absent directory as a saved empty run", () => {
  const root = makeTempDir();
  const dir = path.join(root, "missing");
  try {
    mkdirSync(root, { recursive: true });
    assert.equal(new ReviewStateStore(dir).load(), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
