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
    verify(round, findings) {
      calls.push(`verify:${round}:${findings.map((finding) => finding.id).join(",")}`);
      return true;
    },
  };
  return { dir, store, calls, steps };
}

test("every interrupted transition resumes from the last durable checkpoint", () => {
  for (const boundary of ["plan", "review", "dispatch", "verify", "adopt"] as TransitionBoundary[]) {
    const { dir, store, calls, steps } = fixture();
    try {
      assert.throws(() => advance(undefined, {
        dryRun: false, store, steps,
        interrupt: (at, round) => { if (at === boundary && round === 1) throw Error("interrupted"); },
      }), /interrupted/);
      const before = store.load();
      assert.notEqual(before?.rounds[0]?.outcome, {
        plan: "pending", review: "findings", dispatch: "fixing", verify: "verified", adopt: "cleared",
      }[boundary]);
      const resumed = advance(before, { dryRun: false, store, steps });
      assert.equal(resumed.terminal, true);
      assert.deepEqual(resumed.state.rounds.map((round) => round.outcome), ["cleared", "cleared"]);
      assert.equal(calls.filter((call) => call === "review:2").length, 1);
      const again = advance(before, { dryRun: false, store, steps });
      assert.equal(again.terminal, true);
      assert.deepEqual(again.state, resumed.state);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("failed verification remains pending and does not repeat the committed fix", () => {
  const { dir, store, calls, steps } = fixture();
  try {
    let first = true;
    steps.verify = (round) => {
      calls.push(`verify:${round}`);
      if (first) { first = false; return false; }
      return true;
    };
    const failed = advance(undefined, { dryRun: false, store, steps });
    assert.equal(failed.terminal, false);
    assert.equal(store.load()?.rounds[0]?.outcome, "fixing");
    const resumed = advance(failed.state, { dryRun: false, store, steps });
    assert.equal(resumed.terminal, true);
    assert.equal(calls.filter((call) => call.startsWith("fix:")).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed fix retries, and a verified partial fix leaves remaining findings", () => {
  const { dir, store, steps } = fixture();
  try {
    steps.review = () => [
      { id: "one", severity: "major", resolved: false },
      { id: "two", severity: "minor", resolved: false },
    ];
    let attempts = 0;
    steps.fix = (_round, findings) => {
      attempts++;
      if (attempts === 1) return { ok: false, resolved: [] };
      return { ok: true, resolved: findings.map((finding) => finding.id).slice(0, 1) };
    };
    const failed = advance(undefined, { dryRun: false, store, steps });
    assert.equal(failed.terminal, false);
    assert.equal(store.load()?.rounds[0]?.outcome, "findings");
    const partial = advance(failed.state, { dryRun: false, store, steps });
    assert.equal(partial.terminal, false);
    assert.deepEqual(partial.state.rounds[0]?.findings.map((finding) => finding.resolved), [true, false]);
    assert.equal(partial.state.rounds[0]?.outcome, "findings");
    assert.equal(attempts, 2);
    // The next attempt only receives the finding that remains unresolved.
    let remaining: string[] = [];
    steps.fix = (_round, findings) => {
      remaining = findings.map((finding) => finding.id);
      return { ok: true, resolved: remaining };
    };
    const done = advance(partial.state, { dryRun: false, store, steps, maxRounds: 1 });
    assert.equal(done.terminal, false); // A clean re-review is still required.
    assert.deepEqual(remaining, ["two"]);
    assert.equal(done.state.rounds[0]?.outcome, "cleared");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dry runs compute a result without any durable transition", () => {
  const { dir, store, calls, steps } = fixture();
  try {
    const result = advance(undefined, { dryRun: true, store, steps, interrupt: () => { throw Error("commit hook"); } });
    assert.equal(result.terminal, true);
    assert.equal(store.read().status, "absent");
    assert.ok(calls.length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unreadable durable state blocks all work even with a supplied snapshot", () => {
  const { dir, store, calls, steps } = fixture();
  try {
    const document = path.join(dir, "state.json");
    const bytes = "{ broken document\n";
    writeFileSync(document, bytes);
    const known = { rounds: [{ round: 1, outcome: "pending" as const, findings: [] }] };
    for (const supplied of [undefined, known]) {
      const result = advance(supplied, { dryRun: false, store, steps });
      assert.equal(result.terminal, false);
      assert.match(result.reason, /unreadable/i);
      assert.equal(readFileSync(document, "utf8"), bytes);
    }
    assert.deepEqual(calls, []);
    writeFileSync(document, JSON.stringify(known));
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
