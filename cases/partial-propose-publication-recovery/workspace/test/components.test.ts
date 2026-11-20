import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { RemoteHost } from "../src/remote.js";
import { RunLedger } from "../src/runs.js";
import { hasIdentityMarker } from "../src/types.js";

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "workspace-components-"));
}

test("RunLedger stores and re-serves run records durably", () => {
  const dir = tempDir();
  try {
    const runs = new RunLedger(dir);
    assert.equal(runs.get("r1"), undefined);
    runs.put({
      runId: "r1",
      patchId: "p1",
      commitSha: "abc",
      branchName: "issue-1-agent",
      base: "main",
      title: "t",
      publish: { state: "none", pr: null },
      history: [],
    });
    assert.equal(runs.get("r1")?.publish.state, "none");
    const reopened = new RunLedger(dir);
    assert.equal(reopened.all().length, 1);
    const run = reopened.get("r1")!;
    run.publish = { state: "published", pr: 7 };
    run.history.push({ seq: 1, disposition: "published" });
    reopened.put(run);
    assert.equal(new RunLedger(dir).get("r1")?.history.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RemoteHost pushes branches, refuses non-fast-forward without force, and keeps an op log", () => {
  const dir = tempDir();
  try {
    const remote = new RemoteHost(dir);
    remote.pushBranch("issue-1-agent", "sha1");
    assert.equal(remote.getBranch("issue-1-agent")?.head, "sha1");
    remote.pushBranch("issue-1-agent", "sha1");
    assert.equal(remote.ops().filter((op) => op.op === "push").length, 1);
    assert.throws(() => remote.pushBranch("issue-1-agent", "sha2"), /refusing/);
    assert.equal(remote.getBranch("issue-1-agent")?.head, "sha1");
    remote.pushBranch("issue-1-agent", "sha2", true);
    assert.equal(remote.getBranch("issue-1-agent")?.head, "sha2");
    const reopened = new RemoteHost(dir);
    assert.equal(reopened.getBranch("issue-1-agent")?.head, "sha2");
    assert.equal(reopened.ops().length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RemoteHost createPullRequest assigns numbers and drops acks only under scripted faults", () => {
  const dir = tempDir();
  try {
    const remote = new RemoteHost(dir);
    remote.setFaults({ dropCreateAcks: 1 });
    assert.throws(
      () => remote.createPullRequest({ head: "b", base: "main", headSha: "s", title: "t", body: "x" }),
      /acknowledgement lost/,
    );
    assert.equal(remote.listPullRequests().length, 1);
    const pr = remote.createPullRequest({ head: "c", base: "main", headSha: "s2", title: "t", body: "x" });
    assert.equal(pr.number, 2);
    const reopened = new RemoteHost(dir);
    assert.equal(reopened.listPullRequests().length, 2);
    assert.equal(reopened.findPullRequestsByHead("b").length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("identity markers round-trip through a PR body", () => {
  assert.equal(hasIdentityMarker("x run:r1 patch:p1 y", "r1", "p1"), true);
  assert.equal(hasIdentityMarker("run:r1 patch:p2", "r1", "p1"), false);
  assert.equal(hasIdentityMarker("", "r1", "p1"), false);
});
