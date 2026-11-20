import assert from "node:assert/strict";
import { test } from "node:test";
import { retryContext, runRepairRound, type Finding, type Judgment, type JudgmentLedger, type NonCompletedStatus, type RetryContext } from "../src/index.js";

class Ledger implements JudgmentLedger {
  readonly decisions = new Map<string, Judgment>();
  readonly contexts = new Map<string, RetryContext>();
  readonly discharged = new Set<string>();
  judgment(id: string): Judgment | undefined { return this.decisions.get(id); }
  retry(id: string): RetryContext | undefined { return this.contexts.get(id); }
  isDischarged(id: string): boolean { return this.discharged.has(id); }
  recordAttempt(id: string, status: NonCompletedStatus, reason: string): void {
    const old = this.contexts.get(id);
    this.contexts.set(id, { attempts: (old?.attempts ?? 0) + 1, lastStatus: status, explanation: reason });
  }
  complete(id: string): void { this.discharged.add(id); this.contexts.delete(id); }
}

const finding: Finding = { id: "F-1", head: "head-1", classification: "actionable", detail: "Avoid retrying a timed out repair blindly." };

test("the workspace exposes the requested round API", () => {
  const ledger = new Ledger();
  const result = runRepairRound({ subject: "pr-1", runId: "r1", head: "head-1", findings: [finding], retryLimit: 3 }, {
    ledger, wait: () => undefined, repair: { repair: () => ({ status: "completed", reason: "ok" }) },
  });
  assert.ok(["settled", "armed", "budget-exhausted", "halted"].includes(result.outcome));
  assert.ok(Array.isArray(result.events));
  assert.equal(typeof retryContext, "function");
});
