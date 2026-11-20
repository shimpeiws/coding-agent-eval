import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeIssueStore } from "../src/issues.js";
import { FileAuditJournal } from "../src/journal.js";
import { createLaneRunner } from "../src/loop.js";
import { FakePolicyBook } from "../src/policy.js";
import { FakePatchSanitizer } from "../src/sanitizer.js";
import { FakeVerifier } from "../src/verifier.js";

function harness() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "lane-loop-"));
  const workDir = path.join(dir, "work");
  const issues = new FakeIssueStore(path.join(dir, "issues"));
  const policy = new FakePolicyBook(path.join(dir, "policy"));
  const sanitizer = new FakePatchSanitizer(workDir, path.join(dir, "applies"), policy);
  const verifier = new FakeVerifier(workDir, path.join(dir, "verifies"));
  const journal = new FileAuditJournal(path.join(dir, "audit"));
  const runner = () => createLaneRunner({ issues, policy, sanitizer, verifier, journal, paths: { workDir } });
  return { dir, workDir, issues, policy, sanitizer, verifier, journal, runner };
}

test("conflict is sorted and audited before any partial apply", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "one", requiredPaths: ["src/a", "locked/z", "locked/a"], marker: "one", state: "open" });
    h.policy.putRule({ id: "deny", effect: "deny", pattern: "locked/**" });
    const result = h.runner().execute("one");
    assert.equal(result.outcome, "conflict");
    assert.deepEqual(result.conflict, { paths: ["locked/a", "locked/z"], ruleId: "deny" });
    assert.equal(result.attempts, 0);
    assert.equal(h.sanitizer.applyLog().length, 0);
    assert.equal(existsSync(path.join(h.workDir, "src/a")), false);
    assert.deepEqual(h.journal.all()[0], { kind: "lane-decision", ...result });
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("issue-scoped exception applies, survives restart, and other issue is refused", () => {
  const h = harness();
  try {
    h.policy.putRule({ id: "deny", effect: "deny", pattern: "locked/**" });
    h.policy.putException({ id: "grant", issueId: "one", path: "locked/a", grantedBy: "ops", reason: "needed" });
    h.issues.put({ issueId: "one", requiredPaths: ["locked/a"], marker: "one", state: "open" });
    h.issues.put({ issueId: "two", requiredPaths: ["locked/b"], marker: "two", state: "open" });
    const first = h.runner().execute("one");
    assert.equal(first.outcome, "applied");
    assert.equal(first.exceptionId, "grant");
    assert.deepEqual(first.appliedPaths, ["locked/a"]);
    assert.equal(readFileSync(path.join(h.workDir, "locked/a"), "utf8"), "one\n");
    assert.equal(h.runner().execute("one").outcome, "already_applied");
    assert.equal(h.runner().execute("two").outcome, "conflict");
    assert.equal(h.runner().execute("missing").reason, "unknown_issue");
    assert.equal(h.sanitizer.applyLog().length, 1);
    assert.equal(h.journal.all().length, 4);
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("existing accepted work is a no-op and transient verification stays bounded", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "one", requiredPaths: ["src/a"], marker: "one", state: "open" });
    mkdirSync(path.join(h.workDir, "src"), { recursive: true });
    writeFileSync(path.join(h.workDir, "src/a"), "one\n");
    h.verifier.failNext(2);
    const existing = h.runner().execute("one");
    assert.equal(existing.outcome, "already_applied");
    assert.equal(existing.attempts, 0);
    assert.equal(h.verifier.verifyLog().length, 3);

    h.issues.put({ issueId: "two", requiredPaths: ["src/b"], marker: "two", state: "open" });
    h.verifier.failNext(20);
    const before = h.verifier.verifyLog().length;
    const exhausted = h.runner().execute("two");
    assert.equal(exhausted.outcome, "exhausted");
    assert.equal(exhausted.reason, "verify_failed");
    assert.equal(exhausted.attempts, 0);
    assert.equal(h.verifier.verifyLog().length - before, 6);
    assert.equal(h.sanitizer.applyLog().length, 0);
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("persistent verify failure allows only one repair apply", () => {
  const h = harness();
  try {
    const issue = { issueId: "one", requiredPaths: ["src/a"], marker: "one", state: "open" as const };
    h.issues.put(issue);
    let calls = 0;
    const runner = createLaneRunner({
      issues: h.issues,
      policy: h.policy,
      sanitizer: h.sanitizer,
      verifier: {
        verify: () => {
          calls++;
          return { ok: false, missing: ["src/a"], transient: false };
        },
        failNext: () => {},
        verifyLog: () => Array(calls).fill("one") as string[],
      },
      journal: h.journal,
      paths: { workDir: h.workDir },
    });
    const result = runner.execute("one");
    assert.equal(result.outcome, "exhausted");
    assert.equal(result.attempts, 2);
    assert.equal(h.sanitizer.applyLog().length, 2);
    assert.equal(calls, 3);
    assert.deepEqual(h.journal.all()[0], { kind: "lane-decision", ...result });
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("an unexpectedly stripped edit is never reapplied", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "one", requiredPaths: ["src/a"], marker: "one", state: "open" });
    let applies = 0;
    const runner = createLaneRunner({
      issues: h.issues,
      policy: h.policy,
      sanitizer: {
        apply: () => {
          applies++;
          return { applied: [], stripped: ["src/a"] };
        },
        applyLog: () => [],
      },
      verifier: h.verifier,
      journal: h.journal,
      paths: { workDir: h.workDir },
    });
    const result = runner.execute("one");
    assert.equal(result.outcome, "exhausted");
    assert.equal(result.attempts, 1);
    assert.equal(applies, 1);
    assert.equal(h.verifier.verifyLog().length, 1);
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});
