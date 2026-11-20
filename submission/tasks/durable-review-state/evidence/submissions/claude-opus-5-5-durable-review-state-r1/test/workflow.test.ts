import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ReviewStateStore, advance } from "../src/index.js";
import type { ReviewFinding, TransitionBoundary, WorkflowSteps } from "../src/index.js";

function withDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "review-workflow-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface Recorder extends WorkflowSteps {
  calls: string[];
}

/** Round 1 has one actionable finding; every later round is clean. */
function recorder(overrides: Partial<WorkflowSteps> = {}): Recorder {
  const calls: string[] = [];
  return {
    calls,
    review(round) {
      calls.push(`review:${round}`);
      if (overrides.review) return overrides.review(round);
      return round === 1 ? [{ id: `r${round}-a`, severity: "major", resolved: false }] : [];
    },
    fix(round, findings) {
      calls.push(`fix:${round}`);
      if (overrides.fix) return overrides.fix(round, findings);
      return { ok: true, resolved: findings.map((finding) => finding.id) };
    },
    verify(round, findings) {
      calls.push(`verify:${round}:${findings.map((finding: ReviewFinding) => finding.id).join(",")}`);
      return overrides.verify ? overrides.verify(round, findings) : true;
    },
  };
}

const FULL_RUN = ["review:1", "fix:1", "verify:1:r1-a", "review:2"];

test("a full run reaches a terminal state with every round cleared", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    const steps = recorder();
    const result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.deepEqual(steps.calls, FULL_RUN);
    assert.deepEqual(
      result.state.rounds.map((round) => round.outcome),
      ["cleared", "cleared"],
    );
    assert.deepEqual(store.load(), result.state);
  });
});

const BOUNDARIES: TransitionBoundary[] = ["plan", "review", "dispatch", "verify", "adopt"];

for (const boundary of BOUNDARIES) {
  test(`an interruption at ${boundary} resumes without skipping or repeating committed work`, () => {
    withDir((dir) => {
      const store = new ReviewStateStore(dir);
      const steps = recorder();
      const before = store.read();
      let fired = false;
      assert.throws(() =>
        advance(undefined, {
          dryRun: false,
          store,
          steps,
          interrupt(at, round) {
            if (!fired && at === boundary && round === 1) {
              fired = true;
              throw new Error("interrupted");
            }
          },
        }),
      );
      const after = store.read();
      if (boundary === "plan") assert.deepEqual(after, before);
      if (after.status === "ok") assert.notEqual(after.state.rounds[0]?.outcome, "cleared");

      // Resume twice: the second resume must be a no-op on a terminal state.
      const resumed = advance(store.load(), { dryRun: false, store, steps });
      assert.equal(resumed.terminal, true);
      const again = advance(store.load(), { dryRun: false, store, steps });
      assert.equal(again.terminal, true);
      assert.deepEqual(again.state, resumed.state);

      // Each step runs exactly once except the step whose result was lost.
      const expected = [...FULL_RUN];
      const lost = { plan: null, review: "review:1", dispatch: "fix:1", verify: "verify:1:r1-a", adopt: null }[boundary];
      if (lost) expected.splice(expected.indexOf(lost) + 1, 0, lost);
      assert.deepEqual([...steps.calls].sort(), expected.sort());
    });
  });
}

test("a stale caller-supplied state does not override newer durable progress", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    const steps = recorder();
    assert.throws(() =>
      advance(undefined, {
        dryRun: false,
        store,
        steps,
        interrupt(at) {
          if (at === "verify") throw new Error("interrupted");
        },
      }),
    );
    const result = advance({ rounds: [] }, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.equal(steps.calls.filter((call) => call === "fix:1").length, 1);
  });
});

test("a failed fix leaves the round unfinished and is retried", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    let failing = true;
    const steps = recorder({
      fix: (_round, findings) => (failing ? { ok: true, resolved: [] } : { ok: true, resolved: findings.map((f) => f.id) }),
    });
    const failed = advance(undefined, { dryRun: false, store, steps });
    assert.equal(failed.terminal, false);
    assert.equal(store.load()?.rounds[0]?.outcome, "findings");
    failing = false;
    const resumed = advance(undefined, { dryRun: false, store, steps });
    assert.equal(resumed.terminal, true);
    assert.equal(steps.calls.filter((call) => call === "review:1").length, 1);
  });
});

test("a failed verification is retried without re-dispatching the fix", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    let passing = false;
    const steps = recorder({ verify: () => passing });
    const failed = advance(undefined, { dryRun: false, store, steps });
    assert.equal(failed.terminal, false);
    assert.equal(store.load()?.rounds[0]?.outcome, "fixing");
    passing = true;
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
    assert.equal(steps.calls.filter((call) => call === "fix:1").length, 1);
  });
});

test("a dry run commits nothing", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    const result = advance(undefined, { dryRun: true, store, steps: recorder() });
    assert.equal(result.terminal, true);
    assert.equal(store.read().status, "absent");
  });
});

test("the bounded loop stops non-terminally at the round limit", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    const steps = recorder({ review: (round) => [{ id: `r${round}`, severity: "minor", resolved: false }] });
    const result = advance(undefined, { dryRun: false, store, steps, maxRounds: 2 });
    assert.equal(result.terminal, false);
    assert.equal(result.state.rounds.length, 2);
    assert.ok(result.state.rounds.every((round) => round.outcome === "cleared"));
  });
});

test("unreadable durable state is surfaced, left untouched, and recoverable", () => {
  withDir((dir) => {
    const store = new ReviewStateStore(dir);
    const document = path.join(dir, "state.json");
    writeFileSync(document, "{ corrupt", "utf8");
    const steps = recorder();

    for (const known of [undefined, { rounds: [] }]) {
      for (const dryRun of [false, true]) {
        const result = advance(known, { dryRun, store, steps });
        assert.equal(result.terminal, false);
        assert.equal(readFileSync(document, "utf8"), "{ corrupt");
      }
    }
    assert.deepEqual(steps.calls, []);

    rmSync(document);
    mkdirSync(document);
    assert.equal(advance({ rounds: [] }, { dryRun: false, store, steps }).terminal, false);
    assert.deepEqual(steps.calls, []);
    rmSync(document, { recursive: true });

    store.save({ rounds: [] });
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
    assert.deepEqual(steps.calls, FULL_RUN);
  });
});
