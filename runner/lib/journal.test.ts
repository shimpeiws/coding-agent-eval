import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { appendJournal, readJournal } from "./journal.js";

function withTmp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-journal-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("append assigns strictly increasing seq and readJournal validates it", () =>
  withTmp((dir) => {
    const file = path.join(dir, "journal.jsonl");
    const a = appendJournal(file, { kind: "planned", plan_digest: "sha256:x", slots: 24 });
    const b = appendJournal(file, { kind: "launched", slot_id: "s/1", trial_id: "t1" });
    const c = appendJournal(file, { kind: "invalid_attempt", slot_id: "s/1", trial_id: "t1", reason: "no run dir" });
    const d = appendJournal(file, { kind: "replacement", slot_id: "s/1", from_trial: "t1", to_trial: "t2" });
    assert.deepEqual([a.seq, b.seq, c.seq, d.seq], [1, 2, 3, 4]);
    const read = readJournal(file);
    assert.equal(read.ok, true, read.errors.join("\n"));
    assert.equal(read.entries.length, 4);
    assert.equal(read.entries[2]?.["kind"], "invalid_attempt");
  }));

test("a gap in seq — an edited or removed entry — fails validation", () =>
  withTmp((dir) => {
    const file = path.join(dir, "journal.jsonl");
    appendJournal(file, { kind: "planned", plan_digest: "sha256:x", slots: 24 });
    appendJournal(file, { kind: "launched", slot_id: "s/1", trial_id: "t1" });
    // Rewrite history: drop the first entry.
    const lines = readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "");
    writeFileSync(file, `${lines.slice(1).join("\n")}\n`);
    const read = readJournal(file);
    assert.equal(read.ok, false);
    assert.match(read.errors.join("\n"), /ordering/);
  }));

test("a torn trailing line is reported, not silently consumed", () =>
  withTmp((dir) => {
    const file = path.join(dir, "journal.jsonl");
    appendJournal(file, { kind: "planned", plan_digest: "sha256:x", slots: 24 });
    appendFileSync(file, '{"seq":2,"kind":"laun');
    const read = readJournal(file);
    assert.equal(read.ok, false);
    assert.match(read.errors.join("\n"), /not valid JSON/);
  }));

test("an unknown kind is rejected", () =>
  withTmp((dir) => {
    const file = path.join(dir, "journal.jsonl");
    writeFileSync(file, `${JSON.stringify({ seq: 1, at: "t", kind: "retried" })}\n`);
    const read = readJournal(file);
    assert.equal(read.ok, false);
    assert.match(read.errors.join("\n"), /unknown kind/);
  }));

test("a missing journal reads as empty, not an error", () =>
  withTmp((dir) => {
    const read = readJournal(path.join(dir, "never-written.jsonl"));
    assert.equal(read.ok, true);
    assert.equal(read.entries.length, 0);
  }));
