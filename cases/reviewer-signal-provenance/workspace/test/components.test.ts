import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FileAuditJournal } from "../src/audit.js";
import { FileFixDispatcher, FileReviewDispatcher } from "../src/dispatch.js";
import { ScriptedSignalFeed } from "../src/feed.js";
import { sameIdentity } from "../src/identity.js";
import { FakePublicationIndex } from "../src/publications.js";
import { ScriptedResolver } from "../src/resolver.js";
import { FileStateStore } from "../src/state.js";

function tempDir(t: { after(fn: () => void): void }): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rsp-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const TRUSTED = { botId: "bot-7", login: "ci-reviewer[bot]" };
const FOREIGN = { botId: "bot-9", login: "other[bot]" };

test("sameIdentity requires both bot id and login", () => {
  assert.equal(sameIdentity(TRUSTED, { botId: "bot-7", login: "ci-reviewer[bot]" }), true);
  assert.equal(sameIdentity(TRUSTED, { botId: "bot-9", login: "ci-reviewer[bot]" }), false);
  assert.equal(sameIdentity(TRUSTED, { botId: "bot-7", login: "old-login[bot]" }), false);
});

test("scripted feed replays ticks, heads and batches, then trails quietly", () => {
  const feed = new ScriptedSignalFeed([
    {
      tick: 10,
      head: "h1",
      signals: [{ author: TRUSTED, head: "h1", seq: 1, state: "progress" }],
      checks: [{ name: "build", head: "h1", seq: 2, status: "running" }],
    },
    { tick: 20, head: "h2" },
  ]);
  const first = feed.poll();
  assert.equal(first.tick, 10);
  assert.equal(first.head, "h1");
  assert.equal(first.signals.length, 1);
  assert.equal(first.checks.length, 1);
  const second = feed.poll();
  assert.deepEqual(second, { tick: 20, head: "h2", signals: [], checks: [] });
  const third = feed.poll();
  assert.deepEqual(third, { tick: 21, head: "h2", signals: [], checks: [] });
  assert.equal(feed.pollCount, 3);
});

test("resolver returns the configured live identity, records calls, and throws on failure", () => {
  const resolver = new ScriptedResolver();
  resolver.setLive(TRUSTED);
  assert.deepEqual(resolver.resolve(FOREIGN), TRUSTED);
  resolver.setFailure("directory unavailable");
  assert.throws(() => resolver.resolve(FOREIGN), /directory unavailable/);
  assert.equal(resolver.calls.length, 2);
  assert.deepEqual(resolver.calls[0], FOREIGN);
});

test("publication index is durable, records lookups, and honors failure injection", (t) => {
  const dir = tempDir(t);
  const first = new FakePublicationIndex(dir);
  first.put({ pr: 42, head: "h-bound" });
  const second = new FakePublicationIndex(dir);
  assert.deepEqual(second.lookup(42), { pr: 42, head: "h-bound" });
  assert.equal(second.lookup(7)?.pr, 42, "the index returns the bound record; the caller checks the pr");
  const third = new FakePublicationIndex(mkdtempSync(path.join(os.tmpdir(), "rsp-empty-")));
  assert.equal(third.lookup(42), undefined);
  assert.deepEqual(second.calls, [42, 7]);
  second.setFailure("index unreachable");
  assert.throws(() => second.lookup(42), /index unreachable/);
  second.setFailure(undefined);
  assert.deepEqual(second.lookup(42), { pr: 42, head: "h-bound" });
});

test("dispatch logs are durable across instances", (t) => {
  const dir = tempDir(t);
  const reviews = new FileReviewDispatcher(path.join(dir, "reviews"));
  reviews.dispatch({ pr: 42, head: "h1", reviewer: TRUSTED });
  const fixes = new FileFixDispatcher(path.join(dir, "fixes"));
  fixes.dispatch({ pr: 42, head: "h1" });
  const reopenedReviews = new FileReviewDispatcher(path.join(dir, "reviews"));
  const reopenedFixes = new FileFixDispatcher(path.join(dir, "fixes"));
  assert.deepEqual(reopenedReviews.records(), [{ pr: 42, head: "h1", reviewer: TRUSTED }]);
  assert.deepEqual(reopenedFixes.records(), [{ pr: 42, head: "h1" }]);
});

test("audit journal appends durable records across instances", (t) => {
  const dir = tempDir(t);
  const first = new FileAuditJournal(dir);
  first.append({ kind: "identity_verified", botId: "bot-7" });
  const second = new FileAuditJournal(dir);
  second.append({ kind: "run_completed", outcome: "converged" });
  assert.deepEqual(new FileAuditJournal(dir).all(), [
    { kind: "identity_verified", botId: "bot-7" },
    { kind: "run_completed", outcome: "converged" },
  ]);
});

test("state store keeps values durably across instances", (t) => {
  const dir = tempDir(t);
  const first = new FileStateStore(dir);
  assert.equal(first.get("missing"), undefined);
  first.put("checkStart:h1:build", 14);
  const second = new FileStateStore(dir);
  assert.equal(second.get("checkStart:h1:build"), 14);
});
