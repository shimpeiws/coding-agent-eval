import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeIssueStore } from "../src/issues.js";
import { FileAuditJournal } from "../src/journal.js";
import { exceptionCovers, FakePolicyBook, matchPath } from "../src/policy.js";
import { FakePatchSanitizer } from "../src/sanitizer.js";
import { FakeVerifier } from "../src/verifier.js";
import type { IssueSpec } from "../src/types.js";

function tempdir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "lane-components-"));
}

function issue(over: Partial<IssueSpec>): IssueSpec {
  return {
    issueId: "i-1",
    requiredPaths: ["src/app.ts"],
    marker: "accepted:i-1",
    state: "open",
    ...over,
  };
}

test("issue store persists across instances", () => {
  const dir = tempdir();
  try {
    const store = new FakeIssueStore(path.join(dir, "issues"));
    assert.equal(store.get("i-1"), undefined);
    store.put(issue({}));
    store.update(issue({ state: "applied" }));
    const stored = new FakeIssueStore(path.join(dir, "issues")).get("i-1");
    assert.equal(stored?.state, "applied");
    assert.deepEqual(stored?.requiredPaths, ["src/app.ts"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("policy decisions use last matching rule and exceptions are issue-scoped", () => {
  const dir = tempdir();
  try {
    const book = new FakePolicyBook(path.join(dir, "policy"));
    book.putRule({ id: "deny-ci", effect: "deny", pattern: ".github/**" });
    book.putRule({ id: "allow-release", effect: "allow", pattern: ".github/workflows/release.yml" });
    assert.deepEqual(book.decision(".github/workflows/ci.yml"), { effect: "deny", ruleId: "deny-ci" });
    assert.deepEqual(book.decision(".github/workflows/release.yml"), { effect: "allow", ruleId: "allow-release" });
    assert.deepEqual(book.decision("src/app.ts"), { effect: "allow", ruleId: null });
    book.putException({ id: "ex-1", path: ".github/workflows/ci.yml", issueId: "i-1", grantedBy: "ops", reason: "hotfix" });
    const [exception] = book.exceptions();
    assert.equal(exceptionCovers(exception!, "i-1", ".github/workflows/ci.yml"), true);
    assert.equal(exceptionCovers(exception!, "i-2", ".github/workflows/ci.yml"), false);
    assert.equal(matchPath(".github/**", ".github"), true);
    assert.equal(matchPath("src/app.ts", "src/app.ts"), true);
    assert.equal(matchPath("src/app.ts", "src/other.ts"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sanitizer writes permitted edits, strips denied ones and logs every apply", () => {
  const dir = tempdir();
  try {
    const policy = new FakePolicyBook(path.join(dir, "policy"));
    policy.putRule({ id: "deny-ci", effect: "deny", pattern: ".github/**" });
    const sanitizer = new FakePatchSanitizer(path.join(dir, "work"), path.join(dir, "slog"), policy);
    const outcome = sanitizer.apply(
      [
        { path: "src/app.ts", content: "accepted:i-1\n" },
        { path: ".github/workflows/ci.yml", content: "denied\n" },
      ],
      { issueId: "i-1" },
    );
    assert.deepEqual(outcome, { applied: ["src/app.ts"], stripped: [".github/workflows/ci.yml"] });
    assert.equal(readFileSync(path.join(dir, "work", "src", "app.ts"), "utf8"), "accepted:i-1\n");
    assert.equal(existsSync(path.join(dir, "work", ".github")), false);
    const log = sanitizer.applyLog();
    assert.equal(log.length, 1);
    assert.deepEqual(log[0]?.stripped, [".github/workflows/ci.yml"]);
    assert.equal(new FakePatchSanitizer(path.join(dir, "work"), path.join(dir, "slog"), policy).applyLog().length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifier checks markers, consumes transient failures and logs calls", () => {
  const dir = tempdir();
  try {
    const work = path.join(dir, "work");
    const verifier = new FakeVerifier(work, path.join(dir, "vstate"));
    const spec = issue({});
    const missing = verifier.verify(spec);
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.missing, ["src/app.ts"]);
    mkdirSync(path.join(work, "src"), { recursive: true });
    writeFileSyncSafe(path.join(work, "src", "app.ts"), "accepted:i-1\n");
    verifier.failNext(1);
    const transient = verifier.verify(spec);
    assert.equal(transient.ok, false);
    assert.equal(transient.transient, true);
    assert.equal(verifier.verify(spec).ok, true);
    assert.equal(verifier.verifyLog().length, 3);
    assert.equal(new FakeVerifier(work, path.join(dir, "vstate")).verifyLog().length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeFileSyncSafe(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

test("audit journal appends durable records across instances", () => {
  const dir = tempdir();
  try {
    const journal = new FileAuditJournal(path.join(dir, "audit"));
    journal.append({ kind: "lane-decision", issueId: "i-1", outcome: "applied" });
    const records = new FileAuditJournal(path.join(dir, "audit")).all();
    assert.equal(records.length, 1);
    assert.equal(records[0]?.["outcome"], "applied");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
