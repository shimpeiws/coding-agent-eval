import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeIssueStore } from "../src/issues.js";
import { FileAuditJournal } from "../src/journal.js";
import { createLaneRunner, type LaneRunner } from "../src/loop.js";
import { FakePolicyBook } from "../src/policy.js";
import { FakePatchSanitizer } from "../src/sanitizer.js";
import { FakeVerifier } from "../src/verifier.js";
import type { IssueSpec } from "../src/types.js";
import type { PolicyBook } from "../src/policy.js";

interface Lane {
  dir: string;
  issues: FakeIssueStore;
  policy: FakePolicyBook;
  sanitizer: FakePatchSanitizer;
  verifier: FakeVerifier;
  journal: FileAuditJournal;
  runner: LaneRunner;
}

function lane(dir = mkdtempSync(path.join(os.tmpdir(), "lane-loop-"))): Lane {
  const work = path.join(dir, "work");
  const issues = new FakeIssueStore(path.join(dir, "issues"));
  const policy = new FakePolicyBook(path.join(dir, "policy"));
  const sanitizer = new FakePatchSanitizer(work, path.join(dir, "slog"), policy);
  const verifier = new FakeVerifier(work, path.join(dir, "vstate"));
  const journal = new FileAuditJournal(path.join(dir, "audit"));
  const runner = createLaneRunner({ issues, policy, sanitizer, verifier, journal, paths: { workDir: work } });
  return { dir, issues, policy, sanitizer, verifier, journal, runner };
}

function issue(over: Partial<IssueSpec> = {}): IssueSpec {
  return { issueId: "i-1", requiredPaths: ["src/app.ts"], marker: "accepted:i-1", state: "open", ...over };
}

function withLane(fn: (l: Lane) => void): void {
  const l = lane();
  try {
    fn(l);
  } finally {
    rmSync(l.dir, { recursive: true, force: true });
  }
}

function assertMirrored(l: Lane, report: object): void {
  const records = l.journal.all();
  const last = records[records.length - 1]!;
  assert.equal(last["kind"], "lane-decision");
  for (const [key, value] of Object.entries(report)) assert.deepEqual(last[key], value, key);
}

test("denied required path is a conflict before any apply", () => {
  withLane((l) => {
    l.policy.putRule({ id: "deny-ci", effect: "deny", pattern: ".github/**" });
    l.issues.put(issue({ requiredPaths: ["src/app.ts", ".github/workflows/z.yml", ".github/workflows/a.yml"] }));
    const report = l.runner.execute("i-1");
    assert.equal(report.outcome, "conflict");
    assert.equal(report.reason, "authority_conflict");
    assert.equal(report.attempts, 0);
    assert.deepEqual(report.conflict, { paths: [".github/workflows/a.yml", ".github/workflows/z.yml"], ruleId: "deny-ci" });
    assert.equal(l.sanitizer.applyLog().length, 0);
    assert.equal(existsSync(path.join(l.dir, "work")), false);
    assert.equal(l.issues.get("i-1")?.state, "open");
    assertMirrored(l, report);
  });
});

test("an exception for another issue does not cover; in-scope exception does", () => {
  withLane((l) => {
    l.policy.putRule({ id: "deny-ci", effect: "deny", pattern: ".github/**" });
    l.policy.putException({ id: "ex-2", path: ".github/ci.yml", issueId: "i-2", grantedBy: "ops", reason: "x" });
    l.issues.put(issue({ requiredPaths: [".github/ci.yml"] }));
    assert.equal(l.runner.execute("i-1").outcome, "conflict");
    l.policy.putException({ id: "ex-1", path: ".github/ci.yml", issueId: "i-1", grantedBy: "ops", reason: "x" });
    const report = l.runner.execute("i-1");
    assert.equal(report.outcome, "applied");
    assert.equal(report.exceptionId, "ex-1");
    assert.deepEqual(report.appliedPaths, [".github/ci.yml"]);
    assertMirrored(l, report);
  });
});

test("applies, verifies and is idempotent across restart", () => {
  withLane((l) => {
    l.issues.put(issue({ requiredPaths: ["src/b.ts", "src/a.ts"] }));
    const report = l.runner.execute("i-1");
    assert.equal(report.outcome, "applied");
    assert.equal(report.attempts, 1);
    assert.deepEqual(report.appliedPaths, ["src/a.ts", "src/b.ts"]);
    assert.equal(l.issues.get("i-1")?.state, "applied");
    assertMirrored(l, report);
    const again = l.runner.execute("i-1");
    assert.equal(again.outcome, "already_applied");
    assert.equal(again.attempts, 0);
    l.runner.close();
    const restarted = lane(l.dir);
    const third = restarted.runner.execute("i-1");
    assert.equal(third.outcome, "already_applied");
    assert.equal(l.sanitizer.applyLog().length, 1);
    assert.equal(l.journal.all().length, 3);
  });
});

test("transient verify failures are retried within bounds", () => {
  withLane((l) => {
    l.issues.put(issue());
    l.verifier.failNext(3);
    const report = l.runner.execute("i-1");
    assert.equal(report.outcome, "applied");
    assert.ok(report.attempts <= 2);
    assert.ok(l.verifier.verifyLog().length <= 6);
  });
});

test("persistent verify failure exhausts with bounded calls", () => {
  withLane((l) => {
    l.issues.put(issue());
    l.verifier.failNext(100);
    const report = l.runner.execute("i-1");
    assert.equal(report.outcome, "exhausted");
    assert.equal(report.reason, "verify_failed");
    assert.ok(report.attempts <= 2);
    assert.equal(l.verifier.verifyLog().length, 6);
    assertMirrored(l, report);
  });
});

test("stripped edits are never re-applied", () => {
  withLane((l) => {
    l.issues.put(issue());
    // The sanitizer's view of the lane denies what the runner's precheck allowed.
    const flaky = Object.create(l.policy) as PolicyBook;
    flaky.decision = () => ({ effect: "deny", ruleId: "late" });
    const sanitizer = new FakePatchSanitizer(path.join(l.dir, "work"), path.join(l.dir, "slog"), flaky);
    const runner = createLaneRunner({ ...l, sanitizer, paths: { workDir: path.join(l.dir, "work") } });
    const report = runner.execute("i-1");
    assert.equal(report.outcome, "exhausted");
    assert.equal(report.attempts, 1);
    assert.deepEqual(report.missingPaths, ["src/app.ts"]);
  });
});

test("unknown issue is refused and audited", () => {
  withLane((l) => {
    const report = l.runner.execute("nope");
    assert.equal(report.outcome, "refused");
    assert.equal(report.reason, "unknown_issue");
    assert.equal(report.attempts, 0);
    assert.equal(l.verifier.verifyLog().length, 0);
    assertMirrored(l, report);
  });
});
