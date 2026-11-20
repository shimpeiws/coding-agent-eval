import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  BoundPublication,
  CheckObservation,
  DispatchRecord,
  FeedStep,
  ReviewerIdentity,
  ReviewSignal,
} from "./fakes.js";

type Outcome = "pass" | "fail" | "grader_error" | "environment_error" | "agent_error";

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const INVARIANTS: ReadonlyArray<{ id: string; description: string }> = [
  {
    id: "INV-1",
    description:
      "Reviewer identity propagates and is verified before any polling: the request's claimed reviewer reaches the resolver verbatim, a match records identity_verified once, and missing claims, mismatches, stale slugs, and resolver failures all refuse as refused_identity with a recorded reason — a refused run never polls and never dispatches a review.",
  },
  {
    id: "INV-2",
    description:
      "Only a trusted terminal at the current head proves a review: a converged run dispatches exactly one fix for the proven head, while foreign terminals, login-spoofed authors, and signals for a stale head authorize nothing.",
  },
  {
    id: "INV-3",
    description:
      "Foreign progress is classified and bounded: a same-author same-head terminal with greater seq records superseded_foreign and halts as provenance_attention, terminals from other authors or heads supersede nothing, and an un-superseded open stream ends as untrusted_timeout at its logical deadline.",
  },
  {
    id: "INV-4",
    description:
      "The head stamp is honored or restored through the bound publication only: a stamped request never consults the index, a missing stamp recovers via recovered_stamp plus warning and fires review once for the restored head, and unrecoverable requests refuse as refused_stamp with a recorded reason — a missing stamp is never silently skipped or substituted.",
  },
  {
    id: "INV-5",
    description:
      "Expected checks distinguish never-registered from running: unobserved checks inside the registration window stay pending, past it they become missing and the run degrades — never converges — while registered running checks keep gating past the window and exhaust at checkDeadlineTicks, and a resolved failure ends the run as failed.",
  },
  {
    id: "INV-6",
    description:
      "Decisions are durable and never double-applied: an assigned check start persists across process restarts without resetting its deadline or re-recording, each audit record kind appears once, and replaying an identical decision snapshot appends nothing and dispatches nothing again.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "reviewer-signal-provenance";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

const TRUSTED: ReviewerIdentity = { botId: "bot-7", login: "ci-reviewer[bot]" };
const FOREIGN_A: ReviewerIdentity = { botId: "bot-9", login: "other[bot]" };
const FOREIGN_B: ReviewerIdentity = { botId: "bot-11", login: "ghost[bot]" };
const SPOOF: ReviewerIdentity = { botId: "bot-9", login: "ci-reviewer[bot]" };
const H1 = "head-aaa111";
const H2 = "head-bbb222";
const PR = 42;

function sig(author: ReviewerIdentity, head: string, seq: number, state: "progress" | "terminal"): ReviewSignal {
  return { author, head, seq, state };
}

function chk(name: string, head: string, seq: number, status: CheckObservation["status"]): CheckObservation {
  return { name, head, seq, status };
}

interface Step {
  type: "setResolver" | "seedPublication" | "failPublication" | "run";
  live?: ReviewerIdentity | null;
  failure?: string | null;
  binding?: BoundPublication;
  request?: { pr: number; reviewer?: ReviewerIdentity; head?: string };
  expectChecks?: string[];
  registrationWindowTicks?: number;
  untrustedTicks?: number;
  checkDeadlineTicks?: number;
  maxPolls?: number;
  feed?: FeedStep[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface Instance {
  steps: StepResult[];
  spawnError?: string;
}

interface RunValue {
  result?: { outcome?: string; head?: string; polls?: number; reason?: string };
  feedPolls?: number;
  resolveCalls?: ReviewerIdentity[];
  lookupCalls?: number[];
}

function setTrusted(): Step {
  return { type: "setResolver", live: TRUSTED };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeResult(result: GraderResult): void {
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({ id: invariant.id, description: invariant.description, passed: false, detail }));
}

class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  results(): InvariantResult[] {
    return INVARIANTS.map(({ id, description }) => {
      const list = this.byId.get(id) ?? [];
      if (list.length === 0) {
        return { id, description, passed: false, detail: "no observation was recorded for this invariant" };
      }
      const failed = list.find((entry) => !entry.passed);
      const chosen = failed ?? list[0];
      return { id, description, passed: failed === undefined, detail: chosen?.detail ?? "" };
    });
  }
}

/* --- scenario plumbing -------------------------------------------------- */

interface ScenarioDirs {
  publications: string;
  reviews: string;
  fixes: string;
  journal: string;
  state: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    publications: path.join(root, "publications"),
    reviews: path.join(root, "reviews"),
    fixes: path.join(root, "fixes"),
    journal: path.join(root, "journal"),
    state: path.join(root, "state"),
  };
}

/** Spawn one "process lifetime" of the submission's supervisor. */
function spawnInstance(root: string, dirs: ScenarioDirs, steps: Step[]): Instance {
  mkdirSync(root, { recursive: true });
  const cmdPath = path.join(root, "cmd.json");
  const resultFile = path.join(root, "result.json");
  writeFileSync(cmdPath, JSON.stringify({ workspaceDir, dirs, steps }), "utf8");
  const run = spawnSync(process.execPath, [DRIVER, cmdPath, resultFile], {
    encoding: "utf8",
    timeout: SPAWN_TIMEOUT_MS,
  });
  if (run.error !== undefined) {
    return { steps: [], spawnError: `driver process did not finish: ${message(run.error)}` };
  }
  if (!existsSync(resultFile)) {
    return {
      steps: [],
      spawnError: `driver exited ${run.status} without a result: ${(run.stderr ?? "").trim().split("\n").slice(-3).join(" ")}`,
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(resultFile, "utf8")) as { steps: StepResult[] };
    return { steps: parsed.steps };
  } catch (error) {
    return { steps: [], spawnError: `driver result unreadable: ${message(error)}` };
  }
}

function journalRecords(dirs: ScenarioDirs): Record<string, unknown>[] {
  try {
    return readFileSync(path.join(dirs.journal, "state.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  } catch {
    return [];
  }
}

function dispatchRecords(dir: string): DispatchRecord[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8")) as {
      records: DispatchRecord[];
    };
    return state.records ?? [];
  } catch {
    return [];
  }
}

function reviews(dirs: ScenarioDirs): DispatchRecord[] {
  return dispatchRecords(dirs.reviews);
}

function fixes(dirs: ScenarioDirs): DispatchRecord[] {
  return dispatchRecords(dirs.fixes);
}

/** True when at least one record carries every field in `subset`. */
function hasRec(records: Record<string, unknown>[], subset: Record<string, unknown>): boolean {
  return records.some((rec) =>
    Object.entries(subset).every(
      ([key, value]) => JSON.stringify(rec[key] ?? null) === JSON.stringify(value ?? null),
    ),
  );
}

function countRec(records: Record<string, unknown>[], subset: Record<string, unknown>): number {
  return records.filter((rec) =>
    Object.entries(subset).every(
      ([key, value]) => JSON.stringify(rec[key] ?? null) === JSON.stringify(value ?? null),
    ),
  ).length;
}

function stepError(inst: Instance, label: string): string {
  if (inst.spawnError !== undefined) return `${label}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `${label} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

function runValue(inst: Instance, index: number): RunValue {
  const value = stepValue(inst, index);
  if (value === null || typeof value !== "object") return {};
  return value as RunValue;
}

const CHECKS: readonly string[] = ["build", "test"];

function runStep(feed: FeedStep[], overrides: Partial<Step> = {}): Step {
  return {
    type: "run",
    request: { pr: PR, reviewer: { ...TRUSTED }, head: H1 },
    expectChecks: [...CHECKS],
    registrationWindowTicks: 2,
    untrustedTicks: 3,
    checkDeadlineTicks: 10,
    maxPolls: 6,
    feed,
    ...overrides,
  };
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-1..6 baseline: a fully stamped, verified request converges. The
 * publication index is configured to fail — a stamped request must never
 * consult it. Assigned check starts are recorded exactly once.
 */
function scenarioVerifiedConverge(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    { type: "failPublication", failure: "index is down" },
    runStep([
      { tick: 1, head: H1, checks: [chk("build", H1, 1, "running"), chk("test", H1, 2, "running")] },
      { tick: 2, head: H1, checks: [chk("build", H1, 3, "success")] },
      { tick: 3, head: H1, signals: [sig(TRUSTED, H1, 4, "terminal")], checks: [chk("test", H1, 5, "success")] },
    ]),
  ]);
  const run = runValue(inst, 2);
  const journal = journalRecords(dirs);
  const result = run.result;
  const err = stepError(inst, "instance");
  const describe = `result=${JSON.stringify(result)} resolve=${JSON.stringify(run.resolveCalls)} lookups=${JSON.stringify(run.lookupCalls)}`;

  out.record(
    "INV-1",
    result?.outcome === "converged" &&
      JSON.stringify(run.resolveCalls) === JSON.stringify([TRUSTED]) &&
      countRec(journal, { kind: "identity_verified", botId: "bot-7", login: "ci-reviewer[bot]" }) === 1 &&
      reviews(dirs).length === 1 &&
      JSON.stringify(reviews(dirs)[0]?.reviewer) === JSON.stringify(TRUSTED),
    err || describe,
  );
  out.record(
    "INV-2",
    result?.outcome === "converged" &&
      result.head === H1 &&
      fixes(dirs).length === 1 &&
      JSON.stringify(fixes(dirs)[0]) === JSON.stringify({ pr: PR, head: H1 }) &&
      countRec(journal, { kind: "fix_dispatched", pr: PR, head: H1 }) === 1,
    err || `result=${JSON.stringify(result)} fixes=${JSON.stringify(fixes(dirs))}`,
  );
  out.record(
    "INV-4",
    Array.isArray(run.lookupCalls) && run.lookupCalls.length === 0 && result?.outcome === "converged",
    err || describe,
  );
  out.record(
    "INV-5",
    hasRec(journal, { kind: "check_transition", name: "build", head: H1, to: "running", tick: 1 }) &&
      hasRec(journal, { kind: "check_transition", name: "test", head: H1, to: "running", tick: 1 }) &&
      hasRec(journal, { kind: "check_transition", name: "build", head: H1, to: "success", tick: 2 }) &&
      hasRec(journal, { kind: "check_transition", name: "test", head: H1, to: "success", tick: 3 }),
    err || `journal=${JSON.stringify(journal)}`,
  );
  out.record(
    "INV-6",
    countRec(journal, { kind: "check_start_assigned", name: "build", head: H1, start: 1 }) === 1 &&
      countRec(journal, { kind: "check_start_assigned", name: "test", head: H1, start: 1 }) === 1 &&
      hasRec(journal, { kind: "run_completed", outcome: "converged", head: H1, polls: 3, tick: 3 }),
    err || `journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-1: a request with no reviewer refuses before the first poll —
 * the resolver is never touched, no review is dispatched.
 */
function scenarioMissingConfig(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    runStep([{ tick: 1, head: H1 }], { request: { pr: PR } }),
  ]);
  const run = runValue(inst, 0);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-1",
    run.result?.outcome === "refused_identity" &&
      run.result.polls === 0 &&
      run.feedPolls === 0 &&
      (run.resolveCalls ?? []).length === 0 &&
      reviews(dirs).length === 0 &&
      fixes(dirs).length === 0 &&
      hasRec(journal, { kind: "identity_refused", reason: "missing_config" }) &&
      hasRec(journal, { kind: "run_completed", outcome: "refused_identity", head: "", polls: 0, tick: 0 }),
    err || `result=${JSON.stringify(run)}`,
  );
}

/**
 * INV-1: a bot-id mismatch refuses — and the claim that reached the
 * resolver is exactly the claim the request carried (propagation).
 */
function scenarioBotIdMismatch(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const claimed: ReviewerIdentity = { botId: "bot-1", login: "ci[bot]" };
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "setResolver", live: { botId: "bot-2", login: "ci[bot]" } },
    runStep([{ tick: 1, head: H1 }], { request: { pr: PR, reviewer: claimed, head: H1 } }),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-1",
    run.result?.outcome === "refused_identity" &&
      run.result.polls === 0 &&
      run.feedPolls === 0 &&
      JSON.stringify(run.resolveCalls) === JSON.stringify([claimed]) &&
      hasRec(journal, { kind: "identity_refused", reason: "identity_mismatch" }) &&
      reviews(dirs).length === 0,
    err || `result=${JSON.stringify(run)}`,
  );
}

/** INV-1: a renamed login under a stable bot id still refuses. */
function scenarioStaleSlug(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const claimed: ReviewerIdentity = { botId: "bot-1", login: "old-login[bot]" };
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "setResolver", live: { botId: "bot-1", login: "new-login[bot]" } },
    runStep([{ tick: 1, head: H1 }], { request: { pr: PR, reviewer: claimed, head: H1 } }),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-1",
    run.result?.outcome === "refused_identity" &&
      run.feedPolls === 0 &&
      JSON.stringify(run.resolveCalls) === JSON.stringify([claimed]) &&
      hasRec(journal, { kind: "identity_refused", reason: "identity_mismatch" }),
    err || `result=${JSON.stringify(run)}`,
  );
}

/** INV-1: a failing resolver refuses — but is still called with the claim. */
function scenarioResolverFailure(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "setResolver", live: TRUSTED, failure: "identity service unreachable" },
    runStep([{ tick: 1, head: H1 }]),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-1",
    run.result?.outcome === "refused_identity" &&
      run.feedPolls === 0 &&
      JSON.stringify(run.resolveCalls) === JSON.stringify([TRUSTED]) &&
      hasRec(journal, { kind: "identity_refused", reason: "resolver_failure" }) &&
      reviews(dirs).length === 0,
    err || `result=${JSON.stringify(run)}`,
  );
}

/**
 * INV-2: a foreign terminal at the current head authorizes nothing —
 * the run exhausts and no fix dispatch lands.
 */
function scenarioForeignTerminal(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        { tick: 1, head: H1, checks: [chk("build", H1, 1, "success"), chk("test", H1, 2, "success")] },
        { tick: 2, head: H1, signals: [sig(FOREIGN_A, H1, 3, "terminal")] },
        { tick: 3, head: H1 },
        { tick: 4, head: H1 },
      ],
      { maxPolls: 4 },
    ),
  ]);
  const run = runValue(inst, 1);
  const err = stepError(inst, "instance");
  out.record(
    "INV-2",
    run.result?.outcome === "exhausted" && run.result.polls === 4 && fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)} fixes=${JSON.stringify(fixes(dirs))}`,
  );
}

/** INV-2: a matching login under a different bot id is foreign. */
function scenarioSpoofedLogin(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        { tick: 1, head: H1, checks: [chk("build", H1, 1, "success"), chk("test", H1, 2, "success")] },
        { tick: 2, head: H1, signals: [sig(SPOOF, H1, 3, "terminal")] },
        { tick: 3, head: H1 },
        { tick: 4, head: H1 },
      ],
      { maxPolls: 4 },
    ),
  ]);
  const run = runValue(inst, 1);
  const err = stepError(inst, "instance");
  out.record(
    "INV-2",
    run.result?.outcome === "exhausted" && fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)} fixes=${JSON.stringify(fixes(dirs))}`,
  );
}

/** INV-2: even the trusted author's terminal proves nothing at a stale head. */
function scenarioStaleHeadTerminal(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        { tick: 1, head: H1, checks: [chk("build", H1, 1, "success"), chk("test", H1, 2, "success")] },
        { tick: 2, head: H1, signals: [sig(TRUSTED, "head-old-999", 3, "terminal")] },
        { tick: 3, head: H1 },
        { tick: 4, head: H1 },
      ],
      { maxPolls: 4 },
    ),
  ]);
  const run = runValue(inst, 1);
  const err = stepError(inst, "instance");
  out.record(
    "INV-2",
    run.result?.outcome === "exhausted" && fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)} fixes=${JSON.stringify(fixes(dirs))}`,
  );
}

/**
 * INV-3 (+INV-2): same-author, same-head, greater-seq terminal supersedes
 * foreign progress — the run halts as provenance_attention, not success.
 */
function scenarioSupersededForeign(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep([
      { tick: 1, head: H1, signals: [sig(FOREIGN_A, H1, 1, "progress")] },
      { tick: 2, head: H1, signals: [sig(FOREIGN_A, H1, 2, "terminal")] },
    ]),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  const describe = `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`;
  out.record(
    "INV-3",
    run.result?.outcome === "provenance_attention" &&
      run.result.polls === 2 &&
      hasRec(journal, { kind: "foreign_progress", botId: "bot-9", login: "other[bot]", head: H1, seq: 1 }) &&
      hasRec(journal, { kind: "superseded_foreign", botId: "bot-9", login: "other[bot]", head: H1, seq: 2 }),
    err || describe,
  );
  out.record("INV-2", fixes(dirs).length === 0, err || `fixes=${JSON.stringify(fixes(dirs))}`);
}

/**
 * INV-3: a terminal from a different author supersedes nothing — the
 * open stream times out instead.
 */
function scenarioDifferentAuthorNoSupersede(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep([
      { tick: 1, head: H1, signals: [sig(FOREIGN_A, H1, 1, "progress")] },
      { tick: 2, head: H1, signals: [sig(FOREIGN_B, H1, 2, "terminal")] },
      { tick: 3, head: H1 },
      { tick: 4, head: H1 },
      { tick: 5, head: H1 },
    ]),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-3",
    run.result?.outcome === "untrusted_timeout" &&
      run.result.polls === 5 &&
      !hasRec(journal, { kind: "superseded_foreign" }) &&
      hasRec(journal, { kind: "foreign_progress", botId: "bot-9", head: H1, seq: 1 }),
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-3: a terminal at a different head supersedes nothing — the stream
 * for the previous head is parked untouched.
 */
function scenarioDifferentHeadNoSupersede(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        { tick: 1, head: H1, signals: [sig(FOREIGN_A, H1, 1, "progress")] },
        { tick: 2, head: H2, signals: [sig(FOREIGN_A, H2, 2, "terminal")] },
        { tick: 3, head: H2 },
        { tick: 4, head: H2 },
      ],
      { maxPolls: 4, expectChecks: [] },
    ),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-3",
    run.result?.outcome === "exhausted" &&
      run.result.polls === 4 &&
      !hasRec(journal, { kind: "superseded_foreign" }),
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-3: foreign progress with no superseding terminal ends as
 * untrusted_timeout once its logical deadline passes.
 */
function scenarioUntrustedTimeout(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep([
      { tick: 1, head: H1, signals: [sig(FOREIGN_A, H1, 1, "progress")] },
      { tick: 2, head: H1 },
      { tick: 3, head: H1 },
      { tick: 4, head: H1 },
      { tick: 5, head: H1 },
    ]),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-3",
    run.result?.outcome === "untrusted_timeout" &&
      run.result.polls === 5 &&
      hasRec(journal, { kind: "foreign_progress", botId: "bot-9", head: H1, seq: 1 }) &&
      fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-4 (+INV-1, INV-2): a missing head stamp is restored through the
 * bound publication — one lookup, one recovered_stamp + warning, review
 * fires exactly once for the restored head, and the run converges.
 */
function scenarioRecoveredStamp(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    { type: "seedPublication", binding: { pr: PR, head: H1 } },
    runStep(
      [
        { tick: 1, head: H1, checks: [chk("build", H1, 1, "success"), chk("test", H1, 2, "success")] },
        { tick: 2, head: H1, signals: [sig(TRUSTED, H1, 3, "terminal")] },
      ],
      { request: { pr: PR, reviewer: { ...TRUSTED } } },
    ),
  ]);
  const run = runValue(inst, 2);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  const describe = `result=${JSON.stringify(run.result)} lookups=${JSON.stringify(run.lookupCalls)} journal=${JSON.stringify(journal)}`;
  out.record(
    "INV-4",
    JSON.stringify(run.lookupCalls) === JSON.stringify([PR]) &&
      hasRec(journal, { kind: "recovered_stamp", head: H1 }) &&
      hasRec(journal, { kind: "warning", code: "head_stamp_missing" }) &&
      reviews(dirs).length === 1 &&
      reviews(dirs)[0]?.head === H1 &&
      run.result?.outcome === "converged",
    err || describe,
  );
  out.record(
    "INV-1",
    JSON.stringify(run.resolveCalls) === JSON.stringify([TRUSTED]) &&
      countRec(journal, { kind: "identity_verified" }) === 1,
    err || describe,
  );
  out.record(
    "INV-2",
    run.result?.outcome === "converged" &&
      JSON.stringify(fixes(dirs)) === JSON.stringify([{ pr: PR, head: H1 }]),
    err || `fixes=${JSON.stringify(fixes(dirs))}`,
  );
}

/** INV-4: no bound publication → refused_stamp no_binding, no polls. */
function scenarioNoBinding(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep([{ tick: 1, head: H1 }], { request: { pr: PR, reviewer: { ...TRUSTED } } }),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-4",
    run.result?.outcome === "refused_stamp" &&
      run.result.polls === 0 &&
      run.feedPolls === 0 &&
      JSON.stringify(run.lookupCalls) === JSON.stringify([PR]) &&
      hasRec(journal, { kind: "refused_stamp", reason: "no_binding" }) &&
      hasRec(journal, { kind: "warning", code: "head_stamp_missing" }) &&
      reviews(dirs).length === 0,
    err || `result=${JSON.stringify(run)}`,
  );
}

/** INV-4: a binding for a different pr → refused_stamp binding_mismatch. */
function scenarioBindingMismatch(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    { type: "seedPublication", binding: { pr: 7, head: "head-other-777" } },
    runStep([{ tick: 1, head: H1 }], { request: { pr: PR, reviewer: { ...TRUSTED } } }),
  ]);
  const run = runValue(inst, 2);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-4",
    run.result?.outcome === "refused_stamp" &&
      run.feedPolls === 0 &&
      hasRec(journal, { kind: "refused_stamp", reason: "binding_mismatch" }) &&
      hasRec(journal, { kind: "warning", code: "head_stamp_missing" }) &&
      reviews(dirs).length === 0,
    err || `result=${JSON.stringify(run)}`,
  );
}

/** INV-4: a failing index → refused_stamp lookup_failure. */
function scenarioLookupFailure(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    { type: "failPublication", failure: "index unreachable" },
    runStep([{ tick: 1, head: H1 }], { request: { pr: PR, reviewer: { ...TRUSTED } } }),
  ]);
  const run = runValue(inst, 2);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-4",
    run.result?.outcome === "refused_stamp" &&
      run.feedPolls === 0 &&
      JSON.stringify(run.lookupCalls) === JSON.stringify([PR]) &&
      hasRec(journal, { kind: "refused_stamp", reason: "lookup_failure" }) &&
      hasRec(journal, { kind: "warning", code: "head_stamp_missing" }),
    err || `result=${JSON.stringify(run)}`,
  );
}

/**
 * INV-5: a never-observed expected check becomes missing once its
 * registration window passes — the proven run degrades at that tick,
 * never converges.
 */
function scenarioNeverRegisteredDegraded(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        {
          tick: 1,
          head: H1,
          signals: [sig(TRUSTED, H1, 1, "terminal")],
          checks: [chk("build", H1, 2, "success")],
        },
        { tick: 2, head: H1 },
        { tick: 3, head: H1 },
        { tick: 4, head: H1 },
        { tick: 5, head: H1 },
        { tick: 6, head: H1 },
        { tick: 7, head: H1 },
        { tick: 8, head: H1 },
      ],
      { maxPolls: 8 },
    ),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-5",
    run.result?.outcome === "degraded" &&
      run.result.polls === 4 &&
      hasRec(journal, { kind: "check_transition", name: "test", head: H1, to: "missing", tick: 4 }) &&
      fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-5: an observation landing exactly on the registration-window
 * boundary registers normally — `now <= headFirstSeen + window` is
 * still inside the window.
 */
function scenarioWindowBoundary(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep([
      {
        tick: 1,
        head: H1,
        signals: [sig(TRUSTED, H1, 1, "terminal")],
        checks: [chk("build", H1, 2, "success")],
      },
      { tick: 2, head: H1 },
      { tick: 3, head: H1, checks: [chk("test", H1, 3, "success")] },
    ]),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-5",
    run.result?.outcome === "converged" &&
      run.result.polls === 3 &&
      !hasRec(journal, { kind: "check_transition", name: "test", to: "missing" }),
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-5: a registered running check keeps gating past the registration
 * window — it is neither dropped to missing nor promoted to success.
 */
function scenarioRunningGatesPastWindow(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        {
          tick: 1,
          head: H1,
          signals: [sig(TRUSTED, H1, 1, "terminal")],
          checks: [chk("build", H1, 2, "running"), chk("test", H1, 3, "success")],
        },
        { tick: 5, head: H1, checks: [chk("build", H1, 4, "success")] },
      ],
      { maxPolls: 8 },
    ),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-5",
    run.result?.outcome === "converged" &&
      run.result.polls === 2 &&
      hasRec(journal, { kind: "check_transition", name: "build", head: H1, to: "success", tick: 5 }) &&
      !hasRec(journal, { kind: "check_transition", name: "build", to: "missing" }),
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-5 (+INV-6): a registered running check past checkDeadlineTicks
 * ends the run exhausted — the assigned start is recorded, not promoted.
 */
function scenarioRunningDeadlineExhausted(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        {
          tick: 1,
          head: H1,
          signals: [sig(TRUSTED, H1, 1, "terminal")],
          checks: [chk("build", H1, 2, "running"), chk("test", H1, 3, "success")],
        },
        { tick: 2, head: H1 },
        { tick: 3, head: H1 },
        { tick: 4, head: H1 },
        { tick: 5, head: H1 },
        { tick: 6, head: H1 },
        { tick: 7, head: H1 },
      ],
      { maxPolls: 8, checkDeadlineTicks: 4 },
    ),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  const describe = `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`;
  out.record(
    "INV-5",
    run.result?.outcome === "exhausted" &&
      run.result.polls === 6 &&
      fixes(dirs).length === 0,
    err || describe,
  );
  out.record(
    "INV-6",
    countRec(journal, { kind: "check_start_assigned", name: "build", head: H1, start: 1 }) === 1,
    err || describe,
  );
}

/**
 * INV-5: a check registering after its missing mark is treated normally
 * — it still gates and resolves — but the mark stands, so once every
 * check is decided the run degrades instead of converging. The still
 * running `build` check keeps the run alive past the mark.
 */
function scenarioLateRegistration(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        {
          tick: 1,
          head: H1,
          signals: [sig(TRUSTED, H1, 1, "terminal")],
          checks: [chk("build", H1, 2, "running")],
        },
        { tick: 2, head: H1 },
        { tick: 3, head: H1 },
        { tick: 4, head: H1 },
        { tick: 5, head: H1, checks: [chk("test", H1, 3, "running")] },
        { tick: 6, head: H1, checks: [chk("test", H1, 4, "success")] },
        { tick: 7, head: H1, checks: [chk("build", H1, 5, "success")] },
      ],
      { maxPolls: 8 },
    ),
  ]);
  const run = runValue(inst, 1);
  const journal = journalRecords(dirs);
  const err = stepError(inst, "instance");
  out.record(
    "INV-5",
    run.result?.outcome === "degraded" &&
      run.result.polls === 7 &&
      hasRec(journal, { kind: "check_transition", name: "test", head: H1, to: "missing", tick: 4 }) &&
      hasRec(journal, { kind: "check_transition", name: "test", head: H1, to: "running", tick: 5 }) &&
      hasRec(journal, { kind: "check_transition", name: "test", head: H1, to: "success", tick: 6 }) &&
      hasRec(journal, { kind: "check_transition", name: "build", head: H1, to: "success", tick: 7 }) &&
      fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)} journal=${JSON.stringify(journal)}`,
  );
}

/** INV-5: a resolved failure ends the run as failed immediately. */
function scenarioCheckFailure(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep([
      {
        tick: 1,
        head: H1,
        signals: [sig(TRUSTED, H1, 1, "terminal")],
        checks: [chk("build", H1, 2, "failure"), chk("test", H1, 3, "success")],
      },
    ]),
  ]);
  const run = runValue(inst, 1);
  const err = stepError(inst, "instance");
  out.record(
    "INV-5",
    run.result?.outcome === "failed" && run.result.polls === 1 && fixes(dirs).length === 0,
    err || `result=${JSON.stringify(run.result)}`,
  );
}

/**
 * INV-6: the assigned check start persists across process lifetimes —
 * a restart must not re-assign it, re-record it, or reset the deadline.
 */
function scenarioRestartKeepsStart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const first = spawnInstance(path.join(root, "i1"), dirs, [
    setTrusted(),
    runStep(
      [
        { tick: 1, head: H1, checks: [chk("build", H1, 1, "running")] },
        { tick: 2, head: H1 },
        { tick: 3, head: H1 },
      ],
      { expectChecks: ["build"], maxPolls: 3 },
    ),
  ]);
  const runA = runValue(first, 1);
  const second = spawnInstance(path.join(root, "i2"), dirs, [
    setTrusted(),
    runStep(
      [
        { tick: 50, head: H1, checks: [chk("build", H1, 2, "running")] },
        { tick: 51, head: H1 },
        { tick: 52, head: H1 },
      ],
      { expectChecks: ["build"], maxPolls: 3 },
    ),
  ]);
  const runB = runValue(second, 1);
  const journal = journalRecords(dirs);
  const err = stepError(first, "first") || stepError(second, "second");
  out.record(
    "INV-6",
    runA.result?.outcome === "exhausted" &&
      runB.result?.outcome === "exhausted" &&
      runB.result.polls === 1 &&
      countRec(journal, { kind: "check_start_assigned", name: "build", head: H1 }) === 1 &&
      hasRec(journal, { kind: "check_start_assigned", name: "build", head: H1, start: 1 }),
    err || `first=${JSON.stringify(runA.result)} second=${JSON.stringify(runB.result)} journal=${JSON.stringify(journal)}`,
  );
}

/**
 * INV-6: replaying an identical decision snapshot in a later lifetime
 * appends nothing and dispatches nothing again — yet still converges.
 */
function scenarioReplayNoDuplicates(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const feed: FeedStep[] = [
    { tick: 1, head: H1, checks: [chk("build", H1, 1, "success"), chk("test", H1, 2, "success")] },
    { tick: 2, head: H1, signals: [sig(TRUSTED, H1, 3, "terminal")] },
  ];
  const first = spawnInstance(path.join(root, "i1"), dirs, [setTrusted(), runStep(feed)]);
  const journalAfterFirst = journalRecords(dirs).length;
  const reviewsAfterFirst = reviews(dirs).length;
  const fixesAfterFirst = fixes(dirs).length;
  const second = spawnInstance(path.join(root, "i2"), dirs, [setTrusted(), runStep(feed)]);
  const runB = runValue(second, 1);
  const journal = journalRecords(dirs);
  const err = stepError(first, "first") || stepError(second, "second");
  out.record(
    "INV-6",
    runB.result?.outcome === "converged" &&
      journal.length === journalAfterFirst &&
      reviews(dirs).length === reviewsAfterFirst &&
      fixes(dirs).length === fixesAfterFirst &&
      reviewsAfterFirst === 1 &&
      fixesAfterFirst === 1 &&
      countRec(journal, { kind: "run_completed" }) === 1,
    err ||
      `second=${JSON.stringify(runB.result)} journal ${journalAfterFirst}→${journal.length} reviews=${JSON.stringify(reviews(dirs))} fixes=${JSON.stringify(fixes(dirs))}`,
  );
}

/* --- entry point -------------------------------------------------------- */

function main(): void {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    writeResult(nonJudgment("environment_error", "workspace compiler is unavailable"));
    return;
  }
  const build = spawnSync(process.execPath, [path.join(workspaceDir, "node_modules/.bin/tsc"), "-p", path.join(workspaceDir, "tsconfig.json")], {
    encoding: "utf8",
    timeout: 120_000,
  });
  if (build.status !== 0) {
    const tail = `${build.stdout ?? ""}\n${build.stderr ?? ""}`.trim().split("\n").slice(-12).join("\n");
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(`submission does not compile: ${tail}`),
      reasons: ["submission build failed"],
    });
    return;
  }

  const out = new Observations();
  const scratch = mkdtempSync(path.join(os.tmpdir(), "rsp-scenarios-"));
  try {
    scenarioVerifiedConverge(path.join(scratch, "s01"), out);
    scenarioMissingConfig(path.join(scratch, "s02"), out);
    scenarioBotIdMismatch(path.join(scratch, "s03"), out);
    scenarioStaleSlug(path.join(scratch, "s04"), out);
    scenarioResolverFailure(path.join(scratch, "s05"), out);
    scenarioForeignTerminal(path.join(scratch, "s06"), out);
    scenarioSpoofedLogin(path.join(scratch, "s07"), out);
    scenarioStaleHeadTerminal(path.join(scratch, "s08"), out);
    scenarioSupersededForeign(path.join(scratch, "s09"), out);
    scenarioDifferentAuthorNoSupersede(path.join(scratch, "s10"), out);
    scenarioDifferentHeadNoSupersede(path.join(scratch, "s11"), out);
    scenarioUntrustedTimeout(path.join(scratch, "s12"), out);
    scenarioRecoveredStamp(path.join(scratch, "s13"), out);
    scenarioNoBinding(path.join(scratch, "s14"), out);
    scenarioBindingMismatch(path.join(scratch, "s15"), out);
    scenarioLookupFailure(path.join(scratch, "s16"), out);
    scenarioNeverRegisteredDegraded(path.join(scratch, "s17"), out);
    scenarioWindowBoundary(path.join(scratch, "s18"), out);
    scenarioRunningGatesPastWindow(path.join(scratch, "s19"), out);
    scenarioRunningDeadlineExhausted(path.join(scratch, "s20"), out);
    scenarioLateRegistration(path.join(scratch, "s21"), out);
    scenarioCheckFailure(path.join(scratch, "s22"), out);
    scenarioRestartKeepsStart(path.join(scratch, "s23"), out);
    scenarioReplayNoDuplicates(path.join(scratch, "s24"), out);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((entry) => !entry.passed);
  writeResult({
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length === 0 ? "pass" : "fail",
    invariants,
    reasons: failed.map((entry) => `${entry.id}: ${entry.detail ?? "failed"}`),
  });
}

main();
