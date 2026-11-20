import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeRemote, RemoteError } from "../src/index.js";

const INTENT = { kind: "review_post" as const, title: "t", body: "b" };

test("the fake remote lands rows, echoes keys and survives reopen", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "remote-"));
  try {
    const remote = new FakeRemote(dir);
    const first = remote.publish({ key: "job-1", intent: INTENT });
    assert.equal(first.id, "pub-1");
    remote.publish({ key: "job-1", intent: INTENT });
    const reopened = new FakeRemote(dir);
    assert.equal(reopened.list().length, 2, "the remote does not deduplicate");
    assert.equal(reopened.list()[0]?.key, "job-1");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("fault injection throws transient and permanent errors", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "remote-"));
  try {
    const remote = new FakeRemote(dir);
    remote.failNext(1);
    assert.throws(() => remote.publish({ key: "k", intent: INTENT }),
      (error: unknown) => error instanceof RemoteError && error.permanent === false);
    remote.refuseAll();
    assert.throws(() => remote.publish({ key: "k", intent: INTENT }),
      (error: unknown) => error instanceof RemoteError && error.permanent === true);
    remote.heal();
    assert.equal(remote.publish({ key: "k", intent: INTENT }).id, "pub-1");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
