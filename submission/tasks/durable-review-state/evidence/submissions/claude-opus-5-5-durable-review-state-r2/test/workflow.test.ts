import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ReviewStateStore,
  advance,
  type FixOutcome,
  type ReviewFinding,
  type TransitionBoundary,
  type WorkflowSteps,
} from "../src/index.js";

function makeTempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "review-workflow-"));
}

interface Calls {
  review: number[];
  fix: number[];
  verify: number[];
}

/** Round 1 has one actionable finding; every later round is clean. */
function makeSteps(overrides: Partial<WorkflowSteps> = {}): { steps: WorkflowSteps; calls: Calls } {
  const calls: Calls = { review: [], fix: [], verify: [] };
  const steps: WorkflowSteps = {
    review(round) {
      calls.review.push(round);
      if (overrides.review) return overrides.review(round);
      return round === 1 ? [{ id: "f-1", severity: "major", resolved: false }] : [];
    },
    fix(round, findings) {
      calls.fix.push(round);
      if (overrides.fix) return overrides.fix(round, findings);
      return { ok: true, resolved: findings.map((finding) => finding.id) };
    },
    verify(round, findings) {
      calls.verify.push(round);
      return overrides.verify ? overrides.verify(round, findings) : true;
    },
  };
  return { steps, calls };
}

function interruptAt(target: TransitionBoundary, targetRound: number) {
  let fired = false;
  return (boundary: TransitionBoundary, round: number) => {
    if (!fired && boundary === target && round === targetRound) {
      fired = true;
      throw new Error(`interrupted at ${boundary}:${round}`);
    }
  };
}

test("a clean run reaches a terminal state after a fix and a re-review", () => {
  const dir = makeTempDir();
  try {
    const store = new ReviewStateStore(dir);
    const { steps, calls } = makeSteps();
    const result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.deepEqual(
      result.state.rounds.map((round) => round.outcome),
      ["cleared", "cleared"],
    );
    assert.deepEqual(calls, { review: [1, 2], fix: [1], verify: [1] });
    assert.deepEqual(store.load(), result.state);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const boundary of ["plan", "review", "dispatch", "verify", "adopt"] as const) {
  test(`an interruption at ${boundary} resumes without losing or repeating work`, () => {
    const dir = makeTempDir();
    try {
      const store = new ReviewStateStore(dir);
      const { steps, calls } = makeSteps();
      const interrupt = interruptAt(boundary, 1);
      assert.throws(() => advance(undefined, { dryRun: false, store, steps, interrupt }));
      const saved = store.load();
      assert.ok(!saved?.rounds.some((round) => round.outcome === "cleared"));

      const result = advance(undefined, { dryRun: false, store, steps, interrupt });
      assert.equal(result.terminal, true);
      // Repeated resumes stay terminal and do no further work.
      const before = JSON.stringify(calls);
      assert.equal(advance(undefined, { dryRun: false, store, steps, interrupt }).terminal, true);
      assert.equal(JSON.stringify(calls), before);

      // Only the step whose commit was interrupted runs twice.
      assert.deepEqual(calls.review, boundary === "review" ? [1, 1, 2] : [1, 2]);
      assert.deepEqual(calls.fix, boundary === "dispatch" ? [1, 1] : [1]);
      assert.deepEqual(calls.verify, boundary === "verify" ? [1, 1] : [1]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("a dry run commits nothing", () => {
  const dir = makeTempDir();
  try {
    const store = new ReviewStateStore(dir);
    const { steps } = makeSteps();
    const result = advance(undefined, { dryRun: true, store, steps });
    assert.equal(result.terminal, true);
    assert.equal(store.read().status, "absent");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed or partial fix is not skipped", () => {
  const dir = makeTempDir();
  try {
    const store = new ReviewStateStore(dir);
    const findings: ReviewFinding[] = [
      { id: "a", severity: "major", resolved: false },
      { id: "b", severity: "minor", resolved: false },
    ];
    let attempt = 0;
    const { steps, calls } = makeSteps({
      review: (round) => (round === 1 ? findings : []),
      fix: (_round, actionable): FixOutcome => {
        attempt += 1;
        if (attempt === 1) return { ok: false, resolved: [] };
        if (attempt === 2) return { ok: true, resolved: ["a"] };
        return { ok: true, resolved: actionable.map((finding) => finding.id) };
      },
    });
    let result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, false);
    result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, false);
    assert.equal(store.load()?.rounds[0]?.outcome, "findings");
    result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.deepEqual(result.state.rounds[0]?.remediated, ["a", "b"]);
    assert.deepEqual(calls.review, [1, 2]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed verification sends the round back to be fixed", () => {
  const dir = makeTempDir();
  try {
    const store = new ReviewStateStore(dir);
    let verifications = 0;
    const { steps, calls } = makeSteps({ verify: () => ++verifications > 1 });
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, false);
    assert.equal(store.load()?.rounds[0]?.findings[0]?.resolved, false);
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
    assert.deepEqual(calls.fix, [1, 1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an unreadable document is never overwritten or treated as empty", () => {
  const dir = makeTempDir();
  const document = path.join(dir, "state.json");
  try {
    const store = new ReviewStateStore(dir);
    const { steps, calls } = makeSteps();
    writeFileSync(document, "{ not json", "utf8");
    for (const known of [undefined, { rounds: [] }]) {
      for (const dryRun of [false, true]) {
        const result = advance(known, { dryRun, store, steps });
        assert.equal(result.terminal, false);
        assert.equal(readFileSync(document, "utf8"), "{ not json");
      }
    }
    rmSync(document);
    mkdirSync(document);
    assert.equal(advance({ rounds: [] }, { dryRun: false, store, steps }).terminal, false);
    assert.deepEqual(calls, { review: [], fix: [], verify: [] });

    rmSync(document, { recursive: true });
    store.save({ rounds: [{ round: 1, outcome: "pending", findings: [] }] });
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the bounded loop stops at maxRounds without claiming success", () => {
  const dir = makeTempDir();
  try {
    const store = new ReviewStateStore(dir);
    const { steps } = makeSteps({ review: (round) => [{ id: `f-${round}`, severity: "minor", resolved: false }] });
    const result = advance(undefined, { dryRun: false, store, steps, maxRounds: 2 });
    assert.equal(result.terminal, false);
    assert.equal(result.state.rounds.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
