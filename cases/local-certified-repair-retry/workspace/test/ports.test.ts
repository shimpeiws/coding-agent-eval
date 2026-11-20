import test from "node:test";
import assert from "node:assert/strict";
import {
  GitWriteError,
  LostPublicationError,
  MemoryRepo,
  MemoryTransport,
  UnknownCommitError,
} from "../src/ports.js";

function repo(): MemoryRepo {
  return new MemoryRepo({
    commits: [
      { sha: "base1", parent: null, message: "base", tree: { "a.txt": "base" } },
    ],
    branches: { main: "base1" },
    head: { kind: "branch", name: "main" },
    dirty: { "scratch.txt": "wip" },
  });
}

void test("detach, commit, branch ops, and dirty preservation", () => {
  const r = repo();
  r.detach("base1");
  const sha = r.commit("patch", [{ path: "a.txt", content: "patched" }], {
    agentId: "w",
    ticketId: "t",
  });
  const snap = r.snapshot();
  assert.equal(snap.head.kind, "detached");
  assert.equal((snap.head as { sha: string }).sha, sha);
  assert.equal(snap.commits.get(sha)!.tree["a.txt"], "patched");
  assert.equal(snap.commits.get(sha)!.provenance?.ticketId, "t");
  assert.equal(snap.dirty.get("scratch.txt"), "wip");
  r.setBranch("repair", sha);
  assert.equal(r.snapshot().branches.get("repair"), sha);
  r.deleteBranch("repair");
  assert.equal(r.snapshot().branches.has("repair"), false);
});

void test("failNext fails exactly one mutation", () => {
  const r = repo();
  r.failNext("detach");
  assert.throws(() => r.detach("base1"), GitWriteError);
  r.detach("base1");
  assert.throws(() => r.detach("nope"), UnknownCommitError);
});

void test("deleteBranch refuses missing and checked-out branches", () => {
  const r = repo();
  assert.throws(() => r.deleteBranch("missing"), UnknownCommitError);
  assert.throws(() => r.deleteBranch("main"), GitWriteError);
});

void test("metadata read/write", () => {
  const r = repo();
  assert.equal(r.readMeta(".repair/t.json"), undefined);
  r.writeMeta(".repair/t.json", "{\"step\":\"committed\"}");
  assert.equal(r.readMeta(".repair/t.json"), "{\"step\":\"committed\"}");
});

void test("transport publish, lost ack, and unknown window", () => {
  const t = new MemoryTransport();
  t.publish("b", "s1");
  assert.deepEqual(t.publications(), [{ branch: "b", sha: "s1" }]);
  t.dropNextAck();
  assert.throws(() => t.publish("b", "s2"), LostPublicationError);
  assert.equal(t.actualPublications().length, 2);
  t.setKnown(false);
  assert.equal(t.publicationsKnown(), false);
  assert.deepEqual(t.publications(), []);
  assert.equal(t.actualPublications().length, 2);
});
