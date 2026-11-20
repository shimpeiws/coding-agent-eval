import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeIssueStore } from "../src/issues.js";
import { FileAuditJournal } from "../src/journal.js";
import { createLaneRunner } from "../src/loop.js";
import { FakePolicyBook } from "../src/policy.js";
import { FakePatchSanitizer } from "../src/sanitizer.js";
import { FakeVerifier } from "../src/verifier.js";

function fixture() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "lane-runner-"));
  const workDir = path.join(dir, "work");
  const issues = new FakeIssueStore(path.join(dir, "issues"));
  const policy = new FakePolicyBook(path.join(dir, "policy"));
  const sanitizer = new FakePatchSanitizer(workDir, path.join(dir, "applies"), policy);
  const verifier = new FakeVerifier(workDir, path.join(dir, "verifies"));
  const journal = new FileAuditJournal(path.join(dir, "audit"));
  const runner = () => createLaneRunner({ issues, policy, sanitizer, verifier, journal, paths: { workDir } });
  return { dir, workDir, issues, policy, sanitizer, verifier, journal, runner };
}

test("a denied required path blocks the entire apply and is audited", () => {
  const f = fixture();
  try {
    f.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts", ".github/ci.yml"], marker: "done", state: "open" });
    f.policy.putRule({ id: "deny-ci", pattern: ".github/**", effect: "deny" });
    const report = f.runner().execute("i-1");
    assert.equal(report.outcome, "conflict");
    assert.equal(report.attempts, 0);
    assert.deepEqual(report.conflict, { paths: [".github/ci.yml"], ruleId: "deny-ci" });
    assert.equal(f.sanitizer.applyLog().length, 0);
    assert.equal(existsSync(path.join(f.workDir, "src/app.ts")), false);
    assert.deepEqual(f.journal.all()[0], { kind: "lane-decision", ...report });
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("an issue-scoped exception permits apply, and a restart is idempotent", () => {
  const f = fixture();
  try {
    f.issues.put({ issueId: "i-1", requiredPaths: [".github/ci.yml"], marker: "done", state: "open" });
    f.policy.putRule({ id: "deny-ci", pattern: ".github/**", effect: "deny" });
    f.policy.putException({ id: "other", path: ".github/ci.yml", issueId: "i-2", grantedBy: "ops", reason: "test" });
    assert.equal(f.runner().execute("i-1").outcome, "conflict");
    f.policy.putException({ id: "granted", path: ".github/ci.yml", issueId: "i-1", grantedBy: "ops", reason: "test" });
    const applied = f.runner().execute("i-1");
    assert.equal(applied.outcome, "applied");
    assert.equal(applied.exceptionId, "granted");
    assert.deepEqual(applied.appliedPaths, [".github/ci.yml"]);
    assert.match(readFileSync(path.join(f.workDir, ".github/ci.yml"), "utf8"), /done/);
    const again = f.runner().execute("i-1");
    assert.equal(again.outcome, "already_applied");
    assert.equal(again.attempts, 0);
    assert.equal(f.sanitizer.applyLog().length, 1);
    assert.equal(f.journal.all().length, 3);
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("transient verification is bounded and never causes another apply", () => {
  const f = fixture();
  try {
    f.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "done", state: "open" });
    f.verifier.failNext(10);
    const report = f.runner().execute("i-1");
    assert.equal(report.outcome, "exhausted");
    assert.equal(report.reason, "verify_failed");
    assert.equal(report.attempts, 1);
    assert.equal(f.verifier.verifyLog().length, 6);
    assert.equal(f.sanitizer.applyLog().length, 1);
    assert.deepEqual(f.journal.all()[0], { kind: "lane-decision", ...report });
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("existing accepted files need no apply even through transient checks", () => {
  const f = fixture();
  try {
    f.issues.put({ issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "done", state: "open" });
    mkdirSync(path.join(f.workDir, "src"), { recursive: true });
    writeFileSync(path.join(f.workDir, "src/app.ts"), "done\n");
    f.verifier.failNext(2);
    const report = f.runner().execute("i-1");
    assert.equal(report.outcome, "already_applied");
    assert.equal(report.attempts, 0);
    assert.equal(f.sanitizer.applyLog().length, 0);
    assert.equal(f.issues.get("i-1")?.state, "applied");
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});
