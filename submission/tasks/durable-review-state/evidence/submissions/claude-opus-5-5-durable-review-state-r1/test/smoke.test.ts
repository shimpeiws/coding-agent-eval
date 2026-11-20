import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ReviewStateStore } from "../src/index.js";

test("the durable store reports no state before anything is saved", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "review-state-"));
  try {
    const store = new ReviewStateStore(dir);
    assert.equal(store.load(), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the durable store round-trips review state", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "review-state-"));
  try {
    const store = new ReviewStateStore(dir);
    store.save({
      rounds: [
        {
          round: 1,
          outcome: "findings",
          findings: [{ id: "f-1", severity: "major", resolved: false }],
        },
      ],
    });

    const loaded = store.load();
    assert.equal(loaded?.rounds.length, 1);
    assert.equal(loaded?.rounds[0]?.outcome, "findings");
    assert.equal(loaded?.rounds[0]?.findings[0]?.id, "f-1");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
