import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  anchorKey,
  FakeCommentStore,
  FakeVerdictLog,
  FilePostJournal,
  findingMarker,
  normalizeText,
} from "../src/index.js";

function dir(): string {
  return mkdtempSync(path.join(tmpdir(), "anchor-components-"));
}

test("FakeVerdictLog appends durably and latest() is order-aware", () => {
  const d = dir();
  const store = new FakeVerdictLog(d);
  store.put({ verdictId: "v1", findings: [] });
  store.put({ verdictId: "v2", findings: [] });
  assert.equal(store.get("v1")?.verdictId, "v1");
  assert.equal(store.latest()?.verdictId, "v2");

  const again = new FakeVerdictLog(d);
  assert.equal(again.all().length, 2);
});

test("FakeCommentStore posts, edits with revisions, and seeds foreign comments", () => {
  const store = new FakeCommentStore(dir());
  const posted = store.post({ anchorKey: "a.ts:10:naming", marker: findingMarker("f1"), text: "hello" });
  assert.equal(posted.commentId, "c-1");
  assert.equal(posted.author, "self");
  assert.equal(posted.revision, 1);

  const edited = store.edit("c-1", "new text");
  assert.equal(edited.revision, 2);
  assert.equal(edited.text, "new text");

  store.put({
    commentId: "c-9",
    anchorKey: "a.ts:10:naming",
    author: "foreign",
    marker: null,
    text: "someone else's note",
    revision: 1,
  });
  assert.equal(store.get("c-9")?.author, "foreign");
  assert.equal(store.all().length, 2);
});

test("FilePostJournal appends JSONL records durably", () => {
  const journal = new FilePostJournal(dir());
  journal.append({ kind: "post-decision", findingId: "f1", outcome: "published", targetId: "c-1", digest: "x" });
  journal.append({ kind: "post-decision", findingId: "f2", outcome: "unchanged", targetId: "c-1", digest: "y" });
  assert.equal(journal.all().length, 2);
  assert.equal(journal.all()[1]?.findingId, "f2");
});

test("anchor helpers pin the contract surface", () => {
  assert.equal(anchorKey({ path: "src/a.ts", line: 10, category: "naming" }), "src/a.ts:10:naming");
  assert.equal(findingMarker("f-42"), "<!-- finding:f-42 -->");
  assert.equal(normalizeText("  a\n b\tc "), "a b c");
});
