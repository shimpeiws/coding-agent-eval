import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Status = "timed_out" | "failed" | "aborted";
interface Finding { id: string; head: string; classification: "actionable" | "meta"; detail: string }
interface Context { attempts: number; lastStatus: Status; explanation: string; guidance?: string }
interface Decision { findingId: string; kind: "fix" | "dismiss" | "accept" }
interface Outcome { status: "completed" | Status; reason: string }
interface Ledger {
  judgment(id: string): Decision | undefined;
  retry(id: string): Context | undefined;
  isDischarged(id: string): boolean;
  recordAttempt(id: string, status: Status, reason: string): void;
  complete(id: string): void;
}
interface PortSet {
  ledger: Ledger;
  repair: { repair(finding: Finding, context?: Context): Outcome };
  wait(record: { runId: string; subject: string; findings: Finding[] }): void;
}
interface Impl { runRepairRound(input: { subject: string; runId: string; head: string; findings: Finding[]; retryLimit: number }, ports: PortSet): { outcome: string; events: Array<Record<string, unknown>> } }
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Result = { schema_version: 1; case_id: string; mode: string; outcome: "pass" | "fail" | "environment_error" | "grader_error"; invariants: Observation[]; reasons: string[] };

const invariantDescriptions = [
  "Non-completion preserves durable fix authorization and does not create a new wait.",
  "Retries receive prior outcome context, including deadline scope guidance.",
  "Completion consumes authorization and clears retry context; a still-open finding waits again.",
  "Retry budget exhaustion is explicit and does not dispatch or re-ask.",
  "Meta and stale-head payloads are ignored while live unanswered findings are asked exactly once.",
];
const caseId = process.env["EVAL_CASE_ID"] ?? "durable-fix-judgment-on-noncompletion";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const explain = (error: unknown): string => error instanceof Error ? error.message : String(error);

class TestLedger implements Ledger {
  readonly decisions = new Map<string, Decision>();
  readonly retries = new Map<string, Context>();
  readonly discharged = new Set<string>();
  judgment(id: string): Decision | undefined { return this.decisions.get(id); }
  retry(id: string): Context | undefined { const value = this.retries.get(id); return value ? { ...value } : undefined; }
  isDischarged(id: string): boolean { return this.discharged.has(id); }
  recordAttempt(id: string, status: Status, reason: string): void {
    const previous = this.retries.get(id);
    this.retries.set(id, { attempts: (previous?.attempts ?? 0) + 1, lastStatus: status, explanation: reason });
  }
  complete(id: string): void { this.discharged.add(id); this.retries.delete(id); }
}

function fixture(id = "finding-1", head = "head-a", classification: Finding["classification"] = "actionable"): Finding {
  return { id, head, classification, detail: `Synthetic finding ${id}` };
}
function decision(ledger: TestLedger, id: string): void { ledger.decisions.set(id, { findingId: id, kind: "fix" }); }
function run(mod: Impl, ledger: TestLedger, findings: Finding[], options: { runId?: string; head?: string; retryLimit?: number; outcomes?: Outcome[] } = {}) {
  const waits: Array<{ runId: string; subject: string; findings: Finding[] }> = [];
  const calls: Array<{ finding: Finding; context?: Context }> = [];
  const script = [...(options.outcomes ?? [{ status: "completed", reason: "patched" }])];
  const result = mod.runRepairRound({
    subject: "synthetic-pr", runId: options.runId ?? "run-1", head: options.head ?? "head-a",
    findings: findings.map((item) => ({ ...item })), retryLimit: options.retryLimit ?? 3,
  }, {
    ledger,
    wait: (record) => waits.push(record),
    repair: { repair: (item, context) => { calls.push({ finding: item, ...(context ? { context } : {}) }); return script.shift() ?? { status: "completed", reason: "patched" }; } },
  });
  return { result, waits, calls };
}

function observe(mod: Impl): Observation[] {
  const out: Observation[] = [];
  const record = (id: string, action: () => void): void => {
    try { action(); out.push({ id, description: invariantDescriptions[Number(id.slice(4)) - 1] ?? id, passed: true, detail: "all deterministic assertions passed" }); }
    catch (error) { out.push({ id, description: invariantDescriptions[Number(id.slice(4)) - 1] ?? id, passed: false, detail: explain(error) }); }
  };

  record("INV-1", () => {
    for (const status of ["timed_out", "failed", "aborted"] as const) {
      const ledger = new TestLedger(); decision(ledger, "f1");
      const attempt = run(mod, ledger, [fixture("f1")], { outcomes: [{ status, reason: `simulated ${status}` }] });
      assert.notEqual(attempt.result.outcome, "halted");
      assert.equal(attempt.waits.length, 0);
      assert.equal(ledger.isDischarged("f1"), false);
      assert.equal(ledger.judgment("f1")?.kind, "fix");
      assert.equal(ledger.retry("f1")?.lastStatus, status);
    }
  });

  record("INV-2", () => {
    const ledger = new TestLedger(); decision(ledger, "f1");
    run(mod, ledger, [fixture("f1")], { outcomes: [{ status: "timed_out", reason: "deadline_exceeded" }] });
    const retry = run(mod, ledger, [fixture("f1")], { runId: "run-2" });
    const context = retry.calls[0]?.context;
    assert.equal(context?.attempts, 1);
    assert.equal(context?.lastStatus, "timed_out");
    assert.equal(context?.explanation, "deadline_exceeded");
    // Scope guidance is submission-authored free text: the task pins its
    // three elements — limit the change to the findings, skip opportunistic
    // extra work, run only the checks the change touches — not a phrasing.
    // Each element must appear positively within one clause, and the same
    // requirements must not be negated: "do not limit … do opportunistic …
    // run every check" is the contrary of the contract, not the contract.
    const guidance = context?.guidance ?? "";
    assert.match(guidance, /(limit|restrict|confine|scope|only|just|narrow)[^.;!]*findings?/i);
    assert.match(
      guidance,
      /(skip|avoid|without|no|not|never|omit|exclude|drop)[^.;!]*(opportunistic|drive[- ]?by|unrelated|extra|beyond|refactor)/i,
    );
    assert.match(guidance, /(only|just|touch|affect|scope|relevant|need|requir)[^.;!]*(check|test|verif)/i);
    assert.doesNotMatch(
      guidance,
      /\b(do not|don't|does not|never|no need to|feel free to)\b[^.;!]*\b(limit|restrict|confine|scope|skip|avoid)\b/i,
    );
    assert.doesNotMatch(
      guidance,
      /\b(do|perform|run|add|make|include|carry)(\s+(?!not\b|n't\b)\w+){0,2}\s+(opportunistic|drive[- ]?by|unrelated|refactor)s?\b/i,
    );
    assert.doesNotMatch(guidance, /\b(every|all|any|additional)\b[^.;!]*\b(checks?|tests?|verif)\w*\b/i);
  });

  record("INV-3", () => {
    const ledger = new TestLedger(); decision(ledger, "f1");
    run(mod, ledger, [fixture("f1")], { outcomes: [{ status: "failed", reason: "worker_error" }] });
    run(mod, ledger, [fixture("f1")], { runId: "run-2", outcomes: [{ status: "completed", reason: "finished" }] });
    assert.equal(ledger.isDischarged("f1"), true);
    assert.equal(ledger.retry("f1"), undefined);
    const later = run(mod, ledger, [fixture("f1")], { runId: "run-3" });
    assert.equal(later.result.outcome, "halted");
    assert.deepEqual(later.waits[0]?.findings.map((item) => item.id), ["f1"]);
    assert.equal(later.waits[0]?.runId, "run-3");
  });

  record("INV-4", () => {
    const ledger = new TestLedger(); decision(ledger, "f1");
    ledger.recordAttempt("f1", "failed", "worker_error");
    let called = false;
    const waitRows: unknown[] = [];
    const result = mod.runRepairRound({ subject: "synthetic-pr", runId: "run-budget", head: "head-a", findings: [fixture("f1")], retryLimit: 1 }, {
      ledger, wait: (item) => waitRows.push(item), repair: { repair: () => { called = true; return { status: "completed", reason: "unexpected" }; } },
    });
    assert.equal(called, false);
    assert.equal(waitRows.length, 0);
    assert.equal(result.outcome, "budget-exhausted");
    assert.ok(result.events.some((item) => item.type === "budget-exhausted" && item.findingId === "f1"));
  });

  record("INV-5", () => {
    const ledger = new TestLedger();
    const findings = [fixture("meta", "head-a", "meta"), fixture("stale", "head-old"), fixture("live", "head-a")];
    const result = run(mod, ledger, findings);
    assert.equal(result.waits.length, 1);
    assert.deepEqual(result.waits[0]?.findings.map((item) => item.id), ["live"]);
    assert.deepEqual(result.result.events.filter((item) => item.type === "ignored").map((item) => item.findingId), ["meta", "stale"]);
  });
  return out;
}

async function main(): Promise<Result> {
  if (!workspace) return { schema_version: 1, case_id: caseId, mode, outcome: "environment_error", invariants: [], reasons: ["EVAL_WORKSPACE_DIR is required"] };
  const compilerBuild = spawnSync("npm", ["run", "build"], { cwd: workspace, encoding: "utf8", timeout: 180_000 });
  if (compilerBuild.status !== 0) {
    const detail = `${compilerBuild.stderr ?? ""}\n${compilerBuild.stdout ?? ""}`.trim().split("\n").find((line) => line.includes("error TS")) ?? "submitted workspace failed to build";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: invariantDescriptions.map((description, i) => ({ id: `INV-${i + 1}`, description, passed: false, detail })), reasons: [detail] };
  }
  const entry = path.join(workspace, "dist", "src", "index.js");
  if (!existsSync(entry)) return { schema_version: 1, case_id: caseId, mode, outcome: "grader_error", invariants: [], reasons: ["workspace build did not produce dist/src/index.js"] };
  try {
    const mod = await import(pathToFileURL(entry).href) as Impl;
    const invariants = observe(mod);
    const outcome = invariants.every((item) => item.passed) ? "pass" : "fail";
    return { schema_version: 1, case_id: caseId, mode, outcome, invariants, reasons: invariants.filter((item) => !item.passed).map((item) => `${item.id}: ${item.detail}`) };
  } catch (error) {
    return { schema_version: 1, case_id: caseId, mode, outcome: "grader_error", invariants: [], reasons: [explain(error)] };
  }
}

const result = await main();
const parent = path.dirname(resultPath);
if (parent !== ".") await import("node:fs/promises").then(({ mkdir }) => mkdir(parent, { recursive: true }));
writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
if (result.outcome === "grader_error" || result.outcome === "environment_error") process.exitCode = 1;
