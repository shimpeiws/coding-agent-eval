import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { advance, ReviewStateStore, type TransitionBoundary, type WorkflowSteps } from "../src/index.js";

function fixture() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "review-workflow-"));
  return { dir, store: new ReviewStateStore(dir), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("every interrupted boundary resumes from its last durable commit", () => {
  for (const boundary of ["plan", "review", "dispatch", "verify", "adopt"] as TransitionBoundary[]) {
    const { store, cleanup } = fixture();
    const calls: string[] = [];
    const steps: WorkflowSteps = {
      review(round) {
        calls.push(`review:${round}`);
        return round === 1 ? [{ id: "one", severity: "major", resolved: false }] : [];
      },
      fix(round) {
        calls.push(`fix:${round}`);
        return { ok: true, resolved: ["one"] };
      },
      verify(round) {
        calls.push(`verify:${round}`);
        return true;
      },
    };
    try {
      assert.throws(() => advance(undefined, {
        dryRun: false, store, steps,
        interrupt(at, round) { if (at === boundary && round === 1) throw new Error("interrupted"); },
      }), /interrupted/);
      const before = calls.length;
      const durable = store.load();
      assert.notEqual(durable?.rounds.at(-1)?.outcome, boundary === "adopt" ? "cleared" :
        boundary === "verify" ? "verified" : boundary === "dispatch" ? "fixing" :
          boundary === "review" ? "findings" : "pending");
      const result = advance(durable, { dryRun: false, store, steps });
      assert.equal(result.terminal, true);
      assert.deepEqual(result.state.rounds.map((round) => round.outcome), ["cleared", "cleared"]);
      if (boundary === "adopt") assert.deepEqual(calls.slice(before), ["review:2"]);
      if (boundary === "verify") assert.deepEqual(calls.slice(before), ["verify:1", "review:2"]);
      if (boundary === "dispatch") assert.deepEqual(calls.slice(before), ["fix:1", "verify:1", "review:2"]);
      assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
    } finally {
      cleanup();
    }
  }
});

test("failed fix and verification remain retryable without skipping work", () => {
  const { store, cleanup } = fixture();
  let fixes = 0;
  let verifications = 0;
  const steps: WorkflowSteps = {
    review(round) { return round === 1 ? [{ id: "one", severity: "major", resolved: false }] : []; },
    fix() { fixes++; return { ok: fixes > 1, resolved: ["one"] }; },
    verify() { verifications++; return verifications > 1; },
  };
  try {
    assert.equal(advance(undefined, { dryRun: false, store, steps }).state.rounds[0]?.outcome, "findings");
    assert.equal(advance(undefined, { dryRun: false, store, steps }).state.rounds[0]?.outcome, "fixing");
    const result = advance(undefined, { dryRun: false, store, steps });
    assert.equal(result.terminal, true);
    assert.equal(fixes, 2);
    assert.equal(verifications, 2);
  } finally {
    cleanup();
  }
});

test("dry runs never save and unreadable documents never start work or change bytes", () => {
  const { dir, store, cleanup } = fixture();
  const document = path.join(dir, "state.json");
  let work = 0;
  const steps: WorkflowSteps = {
    review() { work++; return []; },
    fix() { work++; return { ok: true, resolved: [] }; },
    verify() { work++; return true; },
  };
  try {
    assert.equal(advance(undefined, { dryRun: true, store, steps }).terminal, true);
    assert.equal(store.read().status, "absent");
    const broken = Buffer.from("{ malformed durable state\n");
    writeFileSync(document, broken);
    for (const known of [undefined, { rounds: [] }]) {
      const before = work;
      const result = advance(known, { dryRun: false, store, steps });
      assert.equal(result.terminal, false);
      assert.match(result.reason, /unreadable/);
      assert.equal(work, before);
      assert.deepEqual(readFileSync(document), broken);
    }
    writeFileSync(document, JSON.stringify({ rounds: [] }));
    assert.equal(advance(undefined, { dryRun: false, store, steps }).terminal, true);
  } finally {
    cleanup();
  }
});
