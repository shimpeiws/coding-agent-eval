import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeIssueStore } from "../src/issues.js";
import { FileAuditJournal } from "../src/journal.js";
import { FakePolicyBook } from "../src/policy.js";
import { FakePatchSanitizer } from "../src/sanitizer.js";
import { FakeVerifier } from "../src/verifier.js";
import { createLaneRunner } from "../src/loop.js";
import type { IssueSpec } from "../src/types.js";

function harness(dir: string) {
  const policy = new FakePolicyBook(path.join(dir, "policy"));
  const work = path.join(dir, "work");
  const deps = {
    issues: new FakeIssueStore(path.join(dir, "issues")),
    policy,
    sanitizer: new FakePatchSanitizer(work, path.join(dir, "slog"), policy),
    verifier: new FakeVerifier(work, path.join(dir, "vstate")),
    journal: new FileAuditJournal(path.join(dir, "audit")),
    paths: { workDir: work },
  };
  return { ...deps, runner: createLaneRunner(deps) };
}

function withDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "lane-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function spec(over: Partial<IssueSpec> = {}): IssueSpec {
  return { issueId: "i-1", requiredPaths: ["src/b.ts", "src/a.ts"], marker: "m:i-1", state: "open", ...over };
}

test("authority conflict is reported before any apply", () =>
  withDir((dir) => {
    const h = harness(dir);
    h.policy.putRule({ id: "deny-ci", effect: "deny", pattern: ".github/**" });
    h.policy.putException({ id: "ex-x", path: ".github/z.yml", issueId: "i-2", grantedBy: "ops", reason: "other issue" });
    h.issues.put(spec({ requiredPaths: ["src/a.ts", ".github/z.yml", ".github/a.yml"] }));
    const report = h.runner.execute("i-1");
    assert.equal(report.outcome, "conflict");
    assert.equal(report.reason, "authority_conflict");
    assert.equal(report.attempts, 0);
    assert.deepEqual(report.conflict, { paths: [".github/a.yml", ".github/z.yml"], ruleId: "deny-ci" });
    assert.equal(h.sanitizer.applyLog().length, 0);
    assert.equal(h.verifier.verifyLog().length, 0);
    assert.equal(existsSync(path.join(dir, "work")), false);
    const records = h.journal.all();
    assert.equal(records.length, 1);
    assert.deepEqual(records[0]?.["conflict"], report.conflict);
  }));

test("an in-scope exception authorizes the denied path", () =>
  withDir((dir) => {
    const h = harness(dir);
    h.policy.putRule({ id: "deny-ci", effect: "deny", pattern: ".github/**" });
    h.policy.putException({ id: "ex-1", path: ".github/z.yml", issueId: "i-1", grantedBy: "ops", reason: "hotfix" });
    h.issues.put(spec({ requiredPaths: ["src/a.ts", ".github/z.yml"] }));
    const report = h.runner.execute("i-1");
    assert.equal(report.outcome, "applied");
    assert.equal(report.exceptionId, "ex-1");
    assert.equal(report.attempts, 1);
    assert.deepEqual(report.appliedPaths, ["src/a.ts", ".github/z.yml"]);
    assert.equal(h.issues.get("i-1")?.state, "applied");
  }));

test("transient retries stay bounded, then work is idempotent across restarts", () =>
  withDir((dir) => {
    const h = harness(dir);
    h.issues.put(spec());
    h.verifier.failNext(20);
    const exhausted = h.runner.execute("i-1");
    assert.equal(exhausted.outcome, "exhausted");
    assert.equal(exhausted.reason, "verify_failed");
    assert.ok(exhausted.attempts <= 2);
    assert.ok(h.verifier.verifyLog().length <= 6);
    h.verifier.failNext(-h.verifier.verifyLog().length - 100);
    const again = h.runner.execute("i-1");
    assert.equal(again.outcome, "already_applied");
    assert.equal(again.attempts, 0);
    const restart = harness(dir).runner.execute("i-1");
    assert.equal(restart.outcome, "already_applied");
    assert.equal(h.sanitizer.applyLog().length, 1);
    const refused = h.runner.execute("nope");
    assert.equal(refused.outcome, "refused");
    assert.equal(refused.reason, "unknown_issue");
    assert.deepEqual(
      h.journal.all().map((record) => record["outcome"]),
      ["exhausted", "already_applied", "already_applied", "refused"],
    );
  }));

test("a transient failure after apply is retried without re-applying", () =>
  withDir((dir) => {
    const h = harness(dir);
    h.issues.put(spec());
    h.verifier.failNext(2);
    const report = h.runner.execute("i-1");
    assert.equal(report.outcome, "applied");
    assert.equal(report.attempts, 1);
    assert.equal(h.verifier.verifyLog().length, 3);
  }));
