import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ReviewStateStore,
  ReviewStateUnreadableError,
  advance,
  type ReviewFinding,
  type ReviewState,
  type TransitionBoundary,
  type WorkflowSteps,
} from "../src/index.js";

interface Recorder extends WorkflowSteps {
  calls: string[];
}

/** Round 1 has two actionable findings; every later round is clean. */
function makeSteps(overrides: Partial<WorkflowSteps> = {}): Recorder {
  const calls: string[] = [];
  return {
    calls,
    review(round) {
      calls.push(`review:${round}`);
      if (overrides.review) return overrides.review(round);
      return round === 1
        ? [
            { id: "f-1", severity: "critical", resolved: false },
            { id: "f-2", severity: "minor", resolved: true },
            { id: "f-3", severity: "major", resolved: false },
          ]
        : [];
    },
    fix(round, findings) {
      calls.push(`fix:${round}:${findings.map((finding) => finding.id).join(",")}`);
      if (overrides.fix) return overrides.fix(round, findings);
      return { ok: true, resolved: findings.map((finding) => finding.id) };
    },
    verify(round, findings) {
      calls.push(`verify:${round}:${findings.map((finding) => finding.id).join(",")}`);
      return overrides.verify ? overrides.verify(round, findings) : true;
    },
  };
}

function withDir(body: (dir: string, store: ReviewStateStore) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "review-workflow-"));
  try {
    body(dir, new ReviewStateStore(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FULL_RUN = ["review:1", "fix:1:f-1,f-3", "verify:1:f-1,f-3", "review:2"];

test("a full run reaches a terminal state with every round cleared", () => {
  withDir((_dir, store) => {
    const steps = makeSteps();
    const result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.deepEqual(steps.calls, FULL_RUN);
    assert.deepEqual(
      result.state.rounds.map((round) => [round.round, round.outcome]),
      [
        [1, "cleared"],
        [2, "cleared"],
      ],
    );
    assert.deepEqual(store.load(), result.state);

    // Advancing a terminal state does no further work.
    const again = advance(result.state, { dryRun: false, store, steps });
    assert.equal(again.terminal, true);
    assert.deepEqual(steps.calls, FULL_RUN);
  });
});

const BOUNDARIES: Array<[TransitionBoundary, number]> = [
  ["plan", 1],
  ["review", 1],
  ["dispatch", 1],
  ["verify", 1],
  ["adopt", 1],
  ["plan", 2],
  ["review", 2],
  ["adopt", 2],
];

for (const [boundary, round] of BOUNDARIES) {
  test(`an interruption at ${boundary}:${round} resumes without skipping or repeating committed work`, () => {
    withDir((_dir, store) => {
      const steps = makeSteps();
      let fired = false;
      const interrupt = (at: TransitionBoundary, atRound: number): void => {
        if (!fired && at === boundary && atRound === round) {
          fired = true;
          throw new Error("interrupted");
        }
      };
      assert.throws(() => advance(undefined, { dryRun: false, store, steps, interrupt }), /interrupted/);
      const durable = store.load();
      // Nothing uncommitted is represented as cleared.
      const clearedBefore = durable?.rounds.filter((r) => r.outcome === "cleared").length ?? 0;
      assert.ok(clearedBefore <= (boundary === "adopt" ? round - 1 : round));

      // Resume twice (the second call must be a no-op) with a stale state.
      const resumed = advance(undefined, { dryRun: false, store, steps, interrupt });
      assert.equal(resumed.terminal, true);
      const again = advance({ rounds: [] }, { dryRun: false, store, steps, interrupt });
      assert.equal(again.terminal, true);
      assert.deepEqual(again.state, resumed.state);

      // Each step ran at most once more than in an uninterrupted run, and only
      // the step whose commit was interrupted was repeated.
      const expectedRepeat: Partial<Record<TransitionBoundary, string>> = {
        review: `review:${round}`,
        dispatch: "fix:1:f-1,f-3",
        verify: "verify:1:f-1,f-3",
      };
      const repeated = expectedRepeat[boundary];
      const expected = [...FULL_RUN];
      if (repeated) expected.splice(expected.indexOf(repeated) + 1, 0, repeated);
      assert.deepEqual(steps.calls, expected);
    });
  });
}

test("a dry run commits nothing and does not mutate the supplied state", () => {
  withDir((dir, store) => {
    const steps = makeSteps();
    const supplied: ReviewState = { rounds: [] };
    const result = advance(supplied, { dryRun: true, store, steps });
    assert.equal(result.terminal, true);
    assert.deepEqual(supplied, { rounds: [] });
    assert.equal(store.read().status, "absent");
    assert.throws(() => readFileSync(path.join(dir, "state.json")));

    store.save({ rounds: [{ round: 1, outcome: "pending", findings: [] }] });
    const before = readFileSync(path.join(dir, "state.json"));
    advance(undefined, { dryRun: true, store, steps: makeSteps() });
    assert.deepEqual(readFileSync(path.join(dir, "state.json")), before);
  });
});

test("a partial fix keeps the round unfinished and retries the fix", () => {
  withDir((_dir, store) => {
    let attempt = 0;
    const steps = makeSteps({
      fix: (_round, findings) => {
        attempt += 1;
        return attempt === 1 ? { ok: true, resolved: ["f-1"] } : { ok: true, resolved: findings.map((f) => f.id) };
      },
    });
    const first = advance(undefined, { dryRun: false, store, steps });
    assert.equal(first.terminal, false);
    assert.match(first.reason, /f-3/);
    assert.equal(store.load()?.rounds[0]?.outcome, "findings");

    const second = advance(undefined, { dryRun: false, store, steps });
    assert.equal(second.terminal, true);
  });
});

test("a failed verification re-dispatches the fix on resume", () => {
  withDir((_dir, store) => {
    let verifications = 0;
    const steps = makeSteps({ verify: () => ++verifications > 1 });
    const first = advance(undefined, { dryRun: false, store, steps });
    assert.equal(first.terminal, false);
    assert.equal(store.load()?.rounds[0]?.outcome, "findings");

    const second = advance(undefined, { dryRun: false, store, steps });
    assert.equal(second.terminal, true);
    assert.deepEqual(steps.calls, [
      "review:1",
      "fix:1:f-1,f-3",
      "verify:1:f-1,f-3",
      "fix:1:f-1,f-3",
      "verify:1:f-1,f-3",
      "review:2",
    ]);
  });
});

test("the round limit stops a run that keeps finding work, without claiming success", () => {
  withDir((_dir, store) => {
    const finding: ReviewFinding = { id: "f-x", severity: "major", resolved: false };
    const steps = makeSteps({ review: () => [{ ...finding }] });
    const result = advance(undefined, { dryRun: false, store, steps, maxRounds: 2 });
    assert.equal(result.terminal, false);
    assert.equal(result.state.rounds.length, 2);
  });
});

test("verification and review stay bound to their round", () => {
  withDir((_dir, store) => {
    const steps = makeSteps({
      review: (round) => (round <= 2 ? [{ id: `f-r${round}`, severity: "major", resolved: false }] : []),
    });
    const result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.deepEqual(steps.calls, [
      "review:1",
      "fix:1:f-r1",
      "verify:1:f-r1",
      "review:2",
      "fix:2:f-r2",
      "verify:2:f-r2",
      "review:3",
    ]);
    assert.deepEqual(
      result.state.rounds.map((round) => round.findings.map((f) => f.id)),
      [["f-r1"], ["f-r2"], []],
    );
  });
});

for (const kind of ["corrupt JSON", "directory"] as const) {
  test(`an unreadable document (${kind}) is never cleared or overwritten and recovers`, () => {
    withDir((dir, store) => {
      const document = path.join(dir, "state.json");
      if (kind === "directory") mkdirSync(document);
      else writeFileSync(document, "{ not json", "utf8");
      const before = kind === "directory" ? undefined : readFileSync(document);

      const steps = makeSteps();
      const known: ReviewState = { rounds: [{ round: 1, outcome: "cleared", findings: [] }] };
      for (const state of [undefined, known, { rounds: [] }]) {
        for (const dryRun of [false, true]) {
          assert.throws(
            () => advance(state, { dryRun, store, steps }),
            (error: unknown) =>
              error instanceof ReviewStateUnreadableError && error.terminal === false && error.retryable === true,
          );
        }
      }
      assert.deepEqual(steps.calls, []);
      assert.equal(store.read().status, "unreadable");
      if (before) assert.deepEqual(readFileSync(document), before);

      rmSync(document, { recursive: true, force: true });
      store.save({ rounds: [{ round: 1, outcome: "pending", findings: [] }] });
      const result = advance(known, { dryRun: false, store, steps });
      assert.equal(result.terminal, true);
      assert.deepEqual(steps.calls, FULL_RUN);
    });
  });
}
