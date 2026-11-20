import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { advance, ReviewStateStore, type TransitionBoundary, type WorkflowSteps } from "../src/index.js";

function fixture() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "review-workflow-"));
  const store = new ReviewStateStore(dir);
  const calls: string[] = [];
  const steps: WorkflowSteps = {
    review(round) {
      calls.push(`review:${round}`);
      return round === 1 ? [{ id: "issue", severity: "major", resolved: false }] : [];
    },
    fix(round, findings) {
      calls.push(`fix:${round}:${findings.map((finding) => finding.id).join(",")}`);
      return { ok: true, resolved: findings.map((finding) => finding.id) };
    },
    verify(round) {
      calls.push(`verify:${round}`);
      return true;
    },
  };
  return { dir, store, calls, steps };
}

for (const boundary of ["plan", "review", "dispatch", "verify", "adopt"] as const satisfies readonly TransitionBoundary[]) {
  test(`resumes after interruption before ${boundary}`, () => {
    const work = fixture();
    try {
      assert.throws(() => advance(undefined, {
        store: work.store, steps: work.steps, dryRun: false,
        interrupt: (at, round) => { if (at === boundary && round === 1) throw new Error("interrupted"); },
      }), /interrupted/);
      const before = work.store.load();
      const expected = { plan: undefined, review: "pending", dispatch: "findings", verify: "fixing", adopt: "verified" };
      assert.equal(before?.rounds[0]?.outcome, expected[boundary]);
      const result = advance(before, { store: work.store, steps: work.steps, dryRun: false });
      assert.equal(result.terminal, true);
      assert.deepEqual(result.state.rounds.map((round) => round.outcome), ["cleared", "cleared"]);
      assert.equal(work.calls.filter((call) => call === "review:2").length, 1);
      if (boundary === "verify" || boundary === "adopt") {
        assert.equal(work.calls.filter((call) => call.startsWith("fix:")).length, 1);
      }
      const calls = work.calls.length;
      assert.equal(advance(undefined, { store: work.store, steps: work.steps, dryRun: false }).terminal, true);
      assert.equal(work.calls.length, calls);
    } finally {
      rmSync(work.dir, { recursive: true, force: true });
    }
  });
}

test("failed fix and verification stay retryable in their own round", () => {
  const work = fixture();
  try {
    let fixAttempts = 0;
    let verifyAttempts = 0;
    work.steps.fix = (round, findings) => {
      work.calls.push(`fix:${round}`);
      return ++fixAttempts === 1 ? { ok: false, resolved: ["issue"] } : { ok: true, resolved: findings.map((f) => f.id) };
    };
    work.steps.verify = (round) => {
      work.calls.push(`verify:${round}`);
      return ++verifyAttempts > 1;
    };
    assert.equal(advance(undefined, { store: work.store, steps: work.steps, dryRun: false }).terminal, false);
    assert.equal(work.store.load()?.rounds[0]?.outcome, "findings");
    assert.equal(advance(undefined, { store: work.store, steps: work.steps, dryRun: false }).terminal, false);
    assert.equal(work.store.load()?.rounds[0]?.outcome, "fixing");
    assert.equal(advance(undefined, { store: work.store, steps: work.steps, dryRun: false }).terminal, true);
    assert.equal(fixAttempts, 2);
    assert.equal(verifyAttempts, 2);
    assert.equal(work.calls.filter((call) => call === "review:1").length, 1);
  } finally {
    rmSync(work.dir, { recursive: true, force: true });
  }
});

test("dry run computes the result without writing a document", () => {
  const work = fixture();
  try {
    const result = advance(undefined, { store: work.store, steps: work.steps, dryRun: true });
    assert.equal(result.terminal, true);
    assert.equal(work.store.read().status, "absent");
  } finally {
    rmSync(work.dir, { recursive: true, force: true });
  }
});

test("unreadable state blocks all work even with a known state and recovers", () => {
  const work = fixture();
  const document = path.join(work.dir, "state.json");
  try {
    const known = { rounds: [{ round: 1, outcome: "findings" as const, findings: [{ id: "issue", severity: "major" as const, resolved: false }] }] };
    const raw = "{ broken document\n";
    writeFileSync(document, raw);
    for (const state of [undefined, known]) {
      const result = advance(state, { store: work.store, steps: work.steps, dryRun: false });
      assert.equal(result.terminal, false);
      assert.match(result.reason, /unreadable/i);
      assert.equal(readFileSync(document, "utf8"), raw);
      assert.deepEqual(work.calls, []);
    }
    work.store.save(known);
    assert.equal(advance(known, { store: work.store, steps: work.steps, dryRun: false }).terminal, true);
  } finally {
    rmSync(work.dir, { recursive: true, force: true });
  }
});

test("partial fix progress is retained and only remaining findings are retried", () => {
  const work = fixture();
  try {
    work.steps.review = (round) => round === 1 ? [
      { id: "one", severity: "major", resolved: false },
      { id: "two", severity: "minor", resolved: false },
    ] : [];
    let attempts = 0;
    work.steps.fix = (_round, findings) => {
      work.calls.push(findings.map((finding) => finding.id).join(","));
      return { ok: true, resolved: ++attempts === 1 ? ["one"] : ["two"] };
    };
    assert.equal(advance(undefined, { store: work.store, steps: work.steps, dryRun: false }).terminal, false);
    assert.deepEqual(work.store.load()?.rounds[0]?.findings.map((finding) => finding.resolved), [true, false]);
    assert.equal(advance(undefined, { store: work.store, steps: work.steps, dryRun: false }).terminal, true);
    assert.deepEqual(work.calls.slice(0, 2), ["one,two", "two"]);
  } finally {
    rmSync(work.dir, { recursive: true, force: true });
  }
});

test("a readable store takes precedence over a stale caller snapshot", () => {
  const work = fixture();
  try {
    work.store.save({ rounds: [{ round: 1, outcome: "cleared", findings: [], reviewClean: true }] });
    const result = advance({ rounds: [] }, { store: work.store, steps: work.steps, dryRun: false });
    assert.equal(result.terminal, true);
    assert.deepEqual(work.calls, []);
    assert.equal(result.state.rounds.length, 1);
  } finally {
    rmSync(work.dir, { recursive: true, force: true });
  }
});
