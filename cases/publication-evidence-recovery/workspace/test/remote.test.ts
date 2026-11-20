import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeRemote, RemoteError } from "../src/remote.js";

const INTENT = { kind: "advisory_post" as const, title: "t", body: "b" };

function withDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(tmpdir(), "per-remote-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("publish assigns an id and durable state survives re-instantiation", () => {
  withDir((dir) => {
    const remote = new FakeRemote(dir);
    const first = remote.publish({ key: "job-a", intent: INTENT });
    assert.equal(first.id, "pub-1");
    assert.equal(first.status, 201);

    const reopened = new FakeRemote(dir);
    const second = reopened.publish({ key: "job-b", intent: INTENT });
    assert.equal(second.id, "pub-2");

    const again = new FakeRemote(dir);
    assert.deepEqual(
      again.list().map((entry) => entry.key),
      ["job-a", "job-b"],
    );
  });
});

test("list re-serves key and intent but not the original response fields", () => {
  withDir((dir) => {
    const remote = new FakeRemote(dir);
    const response = remote.publish({ key: "job-a", intent: INTENT });
    const [entry] = remote.list();
    assert.equal(entry?.id, response.id);
    assert.equal(entry?.key, "job-a");
    assert.equal(!("requestId" in (entry ?? {})), true);
    assert.equal(!("status" in (entry ?? {})), true);
  });
});

test("failNext injects transient failures then heals", () => {
  withDir((dir) => {
    const remote = new FakeRemote(dir);
    remote.failNext(2);
    for (const expected of [true, true]) {
      assert.throws(
        () => remote.publish({ key: "job-a", intent: INTENT }),
        (error: unknown) => error instanceof RemoteError && error.permanent === !expected,
      );
    }
    remote.publish({ key: "job-a", intent: INTENT });
    assert.equal(remote.list().length, 1);
  });
});

test("refuseAll throws permanent errors until heal", () => {
  withDir((dir) => {
    const remote = new FakeRemote(dir);
    remote.refuseAll();
    assert.throws(
      () => remote.publish({ key: "job-a", intent: INTENT }),
      (error: unknown) => error instanceof RemoteError && error.permanent === true,
    );
    remote.heal();
    remote.publish({ key: "job-a", intent: INTENT });
    assert.equal(remote.list().length, 1);
  });
});
