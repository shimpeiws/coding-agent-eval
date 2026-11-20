import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  const sanitizer = new FakePatchSanitizer(workDir, path.join(dir, "apply"), policy);
  const verifier = new FakeVerifier(workDir, path.join(dir, "verify"));
  const journal = new FileAuditJournal(path.join(dir, "audit"));
  const runner = () => createLaneRunner({ issues, policy, sanitizer, verifier, journal, paths: { workDir } });
  return { dir, workDir, issues, policy, sanitizer, verifier, journal, runner };
}

test("conflicting required paths stop the whole apply and are audited", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts", "z/private", "a/private"], marker: "accepted", state: "open" });
    h.policy.putRule({ id: "deny-z", effect: "deny", pattern: "z/**" });
    h.policy.putRule({ id: "deny-a", effect: "deny", pattern: "a/**" });
    h.policy.putException({ id: "other-only", issueId: "i-2", path: "a/private", grantedBy: "ops", reason: "fixture" });
    const report = h.runner().execute("i-1");
    assert.equal(report.outcome, "conflict");
    assert.equal(report.reason, "authority_conflict");
    assert.equal(report.attempts, 0);
    assert.deepEqual(report.conflict, { paths: ["a/private", "z/private"], ruleId: "deny-a" });
    assert.deepEqual(h.sanitizer.applyLog(), []);
    assert.equal(existsSync(path.join(h.workDir, "src/app.ts")), false);
    assert.deepEqual(h.journal.all()[0], { kind: "lane-decision", ...report });
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("an issue-scoped exception permits apply, and durable state makes replay a no-op", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts", "locked/file"], marker: "accepted", state: "open" });
    h.policy.putRule({ id: "deny", effect: "deny", pattern: "locked/**" });
    h.policy.putException({ id: "grant", issueId: "i-1", path: "locked/file", grantedBy: "ops", reason: "fixture" });
    const first = h.runner().execute("i-1");
    assert.equal(first.outcome, "applied");
    assert.equal(first.attempts, 1);
    assert.equal(first.exceptionId, "grant");
    assert.deepEqual(first.appliedPaths, ["src/app.ts", "locked/file"]);
    assert.equal(readFileSync(path.join(h.workDir, "locked/file"), "utf8").includes("accepted"), true);
    assert.equal(h.issues.get("i-1")?.state, "applied");
    const replay = h.runner().execute("i-1");
    assert.equal(replay.outcome, "already_applied");
    assert.equal(replay.attempts, 0);
    assert.equal(h.sanitizer.applyLog().length, 1);
    assert.deepEqual(h.journal.all().map((record) => record["outcome"]), ["applied", "already_applied"]);
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("transient verification stays within its call budget, and unknown issues are refused", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "accepted", state: "open" });
    h.verifier.failNext(2);
    const applied = h.runner().execute("i-1");
    assert.equal(applied.outcome, "applied");
    assert.equal(applied.attempts, 1);
    assert.equal(h.verifier.verifyLog().length, 4);
    const refused = h.runner().execute("unknown");
    assert.equal(refused.outcome, "refused");
    assert.equal(refused.reason, "unknown_issue");
    assert.equal(refused.attempts, 0);
    assert.deepEqual(h.journal.all()[1], { kind: "lane-decision", ...refused });
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("failed verification permits only one repair apply", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "accepted", state: "open" });
    let calls = 0;
    const verifier = {
      verify: () => {
        calls += 1;
        return { ok: false, missing: ["src/app.ts"], transient: false };
      },
      failNext: () => {},
      verifyLog: () => [],
    };
    const runner = createLaneRunner({
      issues: h.issues, policy: h.policy, sanitizer: h.sanitizer, verifier,
      journal: h.journal, paths: { workDir: h.workDir },
    });
    const report = runner.execute("i-1");
    assert.equal(report.outcome, "exhausted");
    assert.equal(report.reason, "verify_failed");
    assert.equal(report.attempts, 2);
    assert.equal(calls, 3);
    assert.equal(h.sanitizer.applyLog().length, 2);
    assert.deepEqual(h.journal.all()[0], { kind: "lane-decision", ...report });
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("a sanitizer-stripped edit is never retried", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "accepted", state: "open" });
    let calls = 0;
    const sanitizer = {
      apply: () => {
        calls += 1;
        return { applied: [], stripped: ["src/app.ts"] };
      },
      applyLog: () => [],
    };
    const runner = createLaneRunner({
      issues: h.issues, policy: h.policy, sanitizer, verifier: h.verifier,
      journal: h.journal, paths: { workDir: h.workDir },
    });
    const report = runner.execute("i-1");
    assert.equal(report.outcome, "exhausted");
    assert.equal(report.attempts, 1);
    assert.equal(calls, 1);
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});

test("persistent transient verification exhausts at six calls without an apply", () => {
  const h = harness();
  try {
    h.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "accepted", state: "open" });
    h.verifier.failNext(10);
    const report = h.runner().execute("i-1");
    assert.equal(report.outcome, "exhausted");
    assert.equal(report.reason, "verify_failed");
    assert.equal(report.attempts, 0);
    assert.deepEqual(report.missingPaths, ["src/app.ts"]);
    assert.equal(h.verifier.verifyLog().length, 6);
    assert.equal(h.sanitizer.applyLog().length, 0);
  } finally {
    rmSync(h.dir, { recursive: true, force: true });
  }
});
