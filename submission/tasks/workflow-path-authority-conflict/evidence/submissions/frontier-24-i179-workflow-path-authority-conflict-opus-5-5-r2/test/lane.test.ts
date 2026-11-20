import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createLaneRunner,
  FakeIssueStore,
  FakePatchSanitizer,
  FakePolicyBook,
  FakeVerifier,
  FileAuditJournal,
} from "../src/index.js";

function setup(root = mkdtempSync(path.join(tmpdir(), "lane-"))) {
  const workDir = path.join(root, "work");
  const issues = new FakeIssueStore(path.join(root, "issues"));
  const policy = new FakePolicyBook(path.join(root, "policy"));
  const sanitizer = new FakePatchSanitizer(workDir, path.join(root, "applies"), policy);
  const verifier = new FakeVerifier(workDir, path.join(root, "verify"));
  const journal = new FileAuditJournal(path.join(root, "journal"));
  const runner = createLaneRunner({ issues, policy, sanitizer, verifier, journal, paths: { workDir } });
  return { root, workDir, issues, policy, sanitizer, verifier, journal, runner };
}

test("a denied required path is a conflict reported before any apply", () => {
  const h = setup();
  h.policy.putRule({ id: "deny-infra", effect: "deny", pattern: "infra/**" });
  h.issues.put({ issueId: "i", requiredPaths: ["src/a.ts", "infra/z", "infra/b"], marker: "M", state: "open" });
  const r = h.runner.execute("i");
  assert.equal(r.outcome, "conflict");
  assert.equal(r.reason, "authority_conflict");
  assert.deepEqual(r.conflict, { paths: ["infra/b", "infra/z"], ruleId: "deny-infra" });
  assert.equal(r.attempts, 0);
  assert.equal(h.sanitizer.applyLog().length, 0);
  assert.equal(existsSync(path.join(h.workDir, "src/a.ts")), false);
  assert.equal(h.journal.all().length, 1);
});

test("exceptions are issue-scoped; applied work is idempotent across restart", () => {
  const h = setup();
  h.policy.putRule({ id: "deny-infra", effect: "deny", pattern: "infra/**" });
  h.policy.putException({ id: "ex1", path: "infra/b", issueId: "i", grantedBy: "x", reason: "y" });
  h.issues.put({ issueId: "i", requiredPaths: ["infra/b", "src/a.ts"], marker: "M", state: "open" });
  h.issues.put({ issueId: "j", requiredPaths: ["infra/b"], marker: "M", state: "open" });
  assert.equal(h.runner.execute("j").outcome, "conflict");
  h.verifier.failNext(2);
  const r = h.runner.execute("i");
  assert.equal(r.outcome, "applied");
  assert.equal(r.exceptionId, "ex1");
  assert.equal(r.attempts, 1);
  assert.equal(h.issues.get("i")?.state, "applied");
  const again = setup(h.root).runner.execute("i");
  assert.equal(again.outcome, "already_applied");
  assert.equal(again.attempts, 0);
  const refused = setup(h.root).runner.execute("nope");
  assert.equal(refused.outcome, "refused");
  assert.equal(refused.reason, "unknown_issue");
  const records = h.journal.all();
  assert.equal(records.length, 4);
  assert.deepEqual(records[1], { kind: "lane-decision", ...r });
});

test("verification failure is bounded and exhausts", () => {
  const h = setup();
  h.issues.put({ issueId: "i", requiredPaths: ["a"], marker: "M", state: "open" });
  h.verifier.failNext(100);
  const r = h.runner.execute("i");
  assert.equal(r.outcome, "exhausted");
  assert.equal(r.reason, "verify_failed");
  assert.ok(r.attempts <= 2);
  assert.ok(h.verifier.verifyLog().length <= 6);
});
