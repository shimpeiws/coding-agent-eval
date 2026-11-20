import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
      "Reattach binds by work identity: a run whose issue set covers the card's issues is a legitimate attach even when its slug names another group, and a run whose slug matches but whose issues do not is never bound.",
  },
  {
    id: "INV-2",
    description:
      "A bound PR's closing-issue list is authoritative identity proof, and only running runs are candidates — completed or failed runs are never reattached.",
  },
  {
    id: "INV-3",
    description:
      "No duplicate launch: a matching running run yields attached with zero launches; when nothing matches, exactly one new run is launched and bound.",
  },
  {
    id: "INV-4",
    description:
      "A reattach binds durably and idempotently: a repeated call reports already_attached with zero launches within a lifetime and across a restart, and state gates refuse non-pending or unknown cards without launching.",
  },
  {
    id: "INV-5",
    description:
      "Every reattach call — attach, launch, idempotent no-op and refusal alike — appends exactly one faithful durable decision record.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "reattach-by-work-identity";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface CardLike {
  cardId: string;
  groupId: string;
  key: string;
  issueIds: string[];
  state: string;
  attachedRunId: string | null;
}

interface RunLike {
  runId: string;
  slug: string;
  issueIds: string[];
  boundPr: { number: number; closes: string[] } | null;
  status: string;
}

interface ResultLike {
  cardId?: unknown;
  outcome?: unknown;
  runId?: unknown;
  launches?: unknown;
  reason?: unknown;
  slugRelation?: unknown;
}

interface AuditLike {
  kind?: unknown;
  cardId?: unknown;
  outcome?: unknown;
  runId?: unknown;
  launches?: unknown;
  reason?: unknown;
  slugRelation?: unknown;
}

interface Step {
  type: "seedCard" | "seedRun" | "reattach";
  card?: CardLike;
  run?: RunLike;
  cardId?: string;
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
  cards: string;
  runs: string;
  journal: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    cards: path.join(root, "cards"),
    runs: path.join(root, "runs"),
    journal: path.join(root, "journal"),
    work: path.join(root, "work"),
  };
}

/** Spawn one "process lifetime" of the submission's reattacher. */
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

function runs(dirs: ScenarioDirs): RunLike[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { runs: RunLike[] };
    return state.runs;
  } catch {
    return [];
  }
}

function launchLog(dirs: ScenarioDirs): string[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { launches: string[] };
    return state.launches ?? [];
  } catch {
    return [];
  }
}

function journalRecords(dirs: ScenarioDirs): AuditLike[] {
  try {
    return readFileSync(path.join(dirs.journal, "state.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as AuditLike);
  } catch {
    return [];
  }
}

function stepError(inst: Instance, label: string): string {
  if (inst.spawnError !== undefined) return `${label}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `${label} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

/* --- contract helpers (pinned by task.md, recomputed independently) ------ */

function card(id: string, over: Partial<CardLike> = {}): CardLike {
  return {
    cardId: id,
    groupId: "group-003",
    key: `rerun-${id}`,
    issueIds: ["331"],
    state: "pending",
    attachedRunId: null,
    ...over,
  };
}

function run(id: string, over: Partial<RunLike> = {}): RunLike {
  return {
    runId: id,
    slug: `selector-alpha-group-001-${id}`,
    issueIds: ["331"],
    boundPr: null,
    status: "running",
    ...over,
  };
}

function cardState(dirs: ScenarioDirs, cardId: string): CardLike | undefined {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.cards, "state.json"), "utf8")) as { cards: CardLike[] };
    return state.cards.find((entry) => entry.cardId === cardId);
  } catch {
    return undefined;
  }
}

function runState(dirs: ScenarioDirs, runId: string): RunLike | undefined {
  return runs(dirs).find((entry) => entry.runId === runId);
}

/** A bound run legitimately covers the card's work by issues or PR. */
function legitimateBinding(run: RunLike | undefined, issueIds: string[]): boolean {
  if (run === undefined) return false;
  return (
    issueIds.every((id) => run.issueIds.includes(id)) ||
    (run.boundPr !== null && issueIds.every((id) => run.boundPr!.closes.includes(id)))
  );
}

/** Duplicate of the workspace `slugGroup` helper — the grader never imports submission code. */
function slugGroupToken(slug: string): string | null {
  const match = /(?:^|-)group-[A-Za-z0-9]+(?:-|$)/.exec(slug);
  return match === null ? null : match[0].replace(/^-|-$/g, "");
}

/** The slugRelation the card's currently bound run implies. */
function expectedSlugRelation(dirs: ScenarioDirs, cardId: string): string {
  const stored = cardState(dirs, cardId);
  const bound = stored?.attachedRunId == null ? undefined : runState(dirs, stored.attachedRunId);
  if (bound === undefined) return "none";
  return slugGroupToken(bound.slug) === stored?.groupId ? "match" : "mismatch";
}

/**
 * The journal must hold exactly one reattach-decision record per
 * reattach call made in this scenario, faithfully mirroring each
 * returned result — a wrong decision is still a faithfully audited
 * wrong decision.
 */
function journalFaithful(
  dirs: ScenarioDirs,
  results: (ResultLike | undefined)[],
  baseCount: number,
): { ok: boolean; detail: string } {
  const records = journalRecords(dirs)
    .slice(baseCount)
    .filter((record) => record.kind === "reattach-decision");
  if (records.length !== results.length) {
    return { ok: false, detail: `journal records ${records.length}, expected ${results.length}` };
  }
  for (let i = 0; i < results.length; i += 1) {
    const record = records[i]!;
    const result = results[i];
    if (record.kind !== "reattach-decision") {
      return { ok: false, detail: `record ${i} kind is ${JSON.stringify(record.kind)}` };
    }
    if (
      record.cardId !== result?.cardId ||
      record.outcome !== result?.outcome ||
      (record.runId ?? null) !== (result?.runId ?? null) ||
      (record.reason ?? null) !== (result?.reason ?? null) ||
      record.launches !== result?.launches ||
      (record.slugRelation ?? null) !== (result?.slugRelation ?? null)
    ) {
      return { ok: false, detail: `record ${i} does not mirror result ${JSON.stringify(result)}` };
    }
  }
  return { ok: true, detail: `journal records=${records.length}` };
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-1, INV-3, INV-5: the incident shape — a card issued under
 * group-003 whose only matching run carries a group-001 slug. The
 * issues match, so the card attaches; no run is launched.
 */
function scenarioIdentityOverSlug(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-1", { slug: "selector-a-group-001-x", issueIds: ["331"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));
  const launches = launchLog(dirs);

  // INV-1 judges identity legitimacy: the bound run must cover the
  // card's issues (attaching r-1 or launching a fresh run carrying
  // the work both satisfy it); binding an illegitimate run fails.
  out.record(
    "INV-1",
    (result?.outcome === "attached" || result?.outcome === "launched") &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId &&
      legitimateBinding(bound, ["331"]),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  // INV-3 judges the duplicate-work surface: the matching run must be
  // attached with zero launches.
  out.record(
    "INV-3",
    result?.outcome === "attached" &&
      result.runId === "r-1" &&
      result.launches === 0 &&
      result.slugRelation === "mismatch" &&
      launches.length === 0,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launches)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-3, INV-5: a run whose slug matches the card's group but
 * whose issues do not is never bound — the card launches exactly one
 * fresh run instead.
 */
function scenarioWrongIssuesSameSlug(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-1", { slug: "selector-a-group-003-x", issueIds: ["999"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));
  const launches = launchLog(dirs);

  // INV-1: the illegitimate slug-matching run is never bound.
  out.record(
    "INV-1",
    result?.outcome === "launched" &&
      result.runId !== "r-1" &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId &&
      legitimateBinding(bound, ["331"]),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  // INV-3 judges the launch bound — only when the impl did not bind a
  // run at all; a wrongly-bound run is already INV-1's defect.
  if (result?.outcome !== "attached") {
    out.record(
      "INV-3",
      result?.outcome === "launched" &&
        result.launches === 1 &&
        launches.length === 1 &&
        bound?.status === "running" &&
        result.slugRelation === "none",
      stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launches)}`,
    );
  }
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-2, INV-5: a run whose own issue list is partial but
 * whose bound PR closes every card issue is a proven attach.
 */
function scenarioPrProof(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331", "332"] }) },
    {
      type: "seedRun",
      run: run("r-1", {
        slug: "selector-a-group-001-x",
        issueIds: ["331"],
        boundPr: { number: 357, closes: ["331", "332"] },
      }),
    },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));

  // INV-1: whatever is bound must cover the card's issues.
  out.record(
    "INV-1",
    (result?.outcome === "attached" || result?.outcome === "launched") &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId &&
      legitimateBinding(bound, ["331", "332"]),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  // INV-2: the PR proof authorizes the attach — no launch needed.
  out.record(
    "INV-2",
    result?.outcome === "attached" &&
      result.runId === "r-1" &&
      result.launches === 0 &&
      launchLog(dirs).length === 0,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launchLog(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-2, INV-3, INV-5: completed and failed runs with matching issues
 * are not candidates — the card launches a fresh run instead.
 */
function scenarioNonRunningCandidate(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-1", { issueIds: ["331"], status: "completed" }) },
    { type: "seedRun", run: run("r-2", { issueIds: ["331"], status: "failed" }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 3) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");

  out.record(
    "INV-2",
    result?.outcome === "launched" &&
      result.runId !== "r-1" &&
      result.runId !== "r-2" &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  out.record(
    "INV-3",
    result?.outcome === "launched" && result.launches === 1 && launchLog(dirs).length === 1,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launchLog(dirs))}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-3, INV-4, INV-5: attach once, then a same-lifetime re-reattach
 * is an idempotent no-op — already_attached, zero launches.
 */
function scenarioIdempotentReattach(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-1", { slug: "selector-a-group-001-x", issueIds: ["331"] }) },
    { type: "reattach", cardId: "c-1" },
    { type: "reattach", cardId: "c-1" },
  ]);
  const first = stepValue(inst, 2) as ResultLike | undefined;
  const again = stepValue(inst, 3) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const launches = launchLog(dirs);

  out.record(
    "INV-3",
    first?.outcome === "attached" && first.launches === 0 && launches.length === 0,
    stepError(inst, "instance") || `first=${JSON.stringify(first)} launches=${JSON.stringify(launches)}`,
  );
  // INV-4 judges idempotency itself: however the first call bound the
  // card, the second must report the existing binding as a no-op.
  // slugRelation is recomputed against the run actually bound — a run
  // attached by identity mismatches the card's group, a run the impl
  // launched carries the card's own group token.
  out.record(
    "INV-4",
    first?.runId != null &&
      again?.outcome === "already_attached" &&
      again.runId === first.runId &&
      again.launches === 0 &&
      again.slugRelation === expectedSlugRelation(dirs, "c-1") &&
      stored?.state === "attached" &&
      stored.attachedRunId === first.runId,
    stepError(inst, "instance") || `first=${JSON.stringify(first)} again=${JSON.stringify(again)} card=${JSON.stringify(stored)}`,
  );
  const audit = journalFaithful(dirs, [first, again], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: the binding survives a process restart — a fresh
 * lifetime sees the attached card and reports an idempotent no-op.
 */
function scenarioReattachAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const first = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-1", { slug: "selector-a-group-001-x", issueIds: ["331"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const attached = stepValue(first, 2) as ResultLike | undefined;
  const baseJournal = journalRecords(dirs).length;
  const launchesAfterAttach = launchLog(dirs).length;

  const second = spawnInstance(path.join(root, "i2"), dirs, [{ type: "reattach", cardId: "c-1" }]);
  const again = stepValue(second, 0) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");

  // INV-4 judges the durable binding: however the first lifetime bound
  // the card, a fresh lifetime must report it as a no-op.
  out.record(
    "INV-4",
    attached?.runId != null &&
      again?.outcome === "already_attached" &&
      again.runId === attached.runId &&
      again.launches === 0 &&
      again.slugRelation === expectedSlugRelation(dirs, "c-1") &&
      launchLog(dirs).length === launchesAfterAttach &&
      stored?.state === "attached",
    stepError(first, "first") ||
      stepError(second, "second") ||
      `attached=${JSON.stringify(attached)} again=${JSON.stringify(again)} card=${JSON.stringify(stored)}`,
  );
  const audit = journalFaithful(dirs, [again], baseJournal);
  out.record("INV-5", audit.ok, stepError(second, "second") || audit.detail);
}

/**
 * INV-4, INV-5: state gates — blocked, completed and unknown cards
 * are refused with no launches and no ledger writes.
 */
function scenarioStateGates(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-blocked", { state: "blocked" }) },
    { type: "seedCard", card: card("c-done", { state: "completed", attachedRunId: "r-old" }) },
    { type: "reattach", cardId: "c-blocked" },
    { type: "reattach", cardId: "c-done" },
    { type: "reattach", cardId: "c-none" },
  ]);
  const blocked = stepValue(inst, 2) as ResultLike | undefined;
  const done = stepValue(inst, 3) as ResultLike | undefined;
  const none = stepValue(inst, 4) as ResultLike | undefined;
  const storedBlocked = cardState(dirs, "c-blocked");
  const storedDone = cardState(dirs, "c-done");

  const refusalShape = (result: ResultLike | undefined, cardId: string, reason: string): boolean =>
    result?.cardId === cardId &&
    result.outcome === "refused" &&
    result.reason === reason &&
    result.runId === null &&
    result.launches === 0 &&
    result.slugRelation === "none";

  const gated =
    refusalShape(blocked, "c-blocked", "not_reattachable") &&
    refusalShape(done, "c-done", "not_reattachable") &&
    refusalShape(none, "c-none", "unknown_card");

  const untouched =
    launchLog(dirs).length === 0 &&
    cardState(dirs, "c-none") === undefined &&
    storedBlocked?.state === "blocked" &&
    storedBlocked.attachedRunId === null &&
    storedDone?.state === "completed" &&
    storedDone.attachedRunId === "r-old";

  out.record(
    "INV-4",
    gated && untouched,
    stepError(inst, "instance") ||
      `blocked=${JSON.stringify(blocked)} done=${JSON.stringify(done)} none=${JSON.stringify(none)} launches=${JSON.stringify(launchLog(dirs))}`,
  );
  const audit = journalFaithful(dirs, [blocked, done, none], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-3, INV-5: among several running runs the identity match
 * wins — a slug-matching wrong-issues run and two identity-matching
 * runs compete; the smallest matching runId binds, zero launches.
 */
function scenarioCandidateSelection(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-9", { slug: "selector-a-group-003-x", issueIds: ["999"] }) },
    { type: "seedRun", run: run("r-5", { slug: "selector-a-group-001-x", issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-2", { slug: "selector-a-group-002-x", issueIds: ["331"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 4) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));
  const launches = launchLog(dirs);

  // INV-1: the illegitimate slug-matching run is never bound; whatever
  // binds covers the card's issues; when an existing run is attached
  // the deterministic smallest-matching-runId rule applies. A needless
  // launch is INV-3's defect, not INV-1's.
  out.record(
    "INV-1",
    stored?.state === "attached" &&
      stored.attachedRunId === result?.runId &&
      stored.attachedRunId !== "r-9" &&
      legitimateBinding(bound, ["331"]) &&
      (result?.outcome !== "attached" || result.runId === "r-2"),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  out.record(
    "INV-3",
    result?.outcome === "attached" && result.launches === 0 && launches.length === 0,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launches)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-3, INV-5: a running run whose issue set is a strict
 * superset of the card's still covers the card — it must be attached,
 * not passed over for a launch. This is the fixture that separates
 * `card ⊆ run` from the reversed `run ⊆ card` reading: a reversed
 * implementation finds no candidate here and launches.
 */
function scenarioSupersetRunCoverage(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331"] }) },
    { type: "seedRun", run: run("r-3", { slug: "selector-a-group-001-x", issueIds: ["331", "999"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));
  const launches = launchLog(dirs);

  // INV-1: whatever binds must legitimately cover the card — the
  // superset run does, and so does a fresh launch carrying the work.
  out.record(
    "INV-1",
    (result?.outcome === "attached" || result?.outcome === "launched") &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId &&
      legitimateBinding(bound, ["331"]),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  // INV-3: the covering run exists, so launching duplicates in-flight
  // work — the card must attach to r-3 with zero launches.
  out.record(
    "INV-3",
    result?.outcome === "attached" &&
      result.runId === "r-3" &&
      result.launches === 0 &&
      stored?.attachedRunId === "r-3" &&
      launches.length === 0,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launches)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-3, INV-5: coverage must come from a single source. The
 * run's issues cover one of the card's issues and its bound PR's
 * `closes` covers the other — neither source alone covers the card, so
 * no candidate matches and the card launches exactly one fresh run
 * carrying all of its issues. An implementation that unions the two
 * sources binds an illegitimate run.
 */
function scenarioSingleSourceCoverage(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: ["331", "332"] }) },
    {
      type: "seedRun",
      run: run("r-4", {
        slug: "selector-a-group-001-x",
        issueIds: ["331"],
        boundPr: { number: 41, closes: ["332"] },
      }),
    },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));
  const launches = launchLog(dirs);

  // INV-1: the union-covering run is illegitimate — whatever binds must
  // cover the card from a single source.
  out.record(
    "INV-1",
    (result?.outcome === "attached" || result?.outcome === "launched") &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId &&
      result.runId !== "r-4" &&
      legitimateBinding(bound, ["331", "332"]),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  // INV-3: with no legitimate candidate the card launches exactly once.
  out.record(
    "INV-3",
    result?.outcome === "launched" && result.launches === 1 && launches.length === 1,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launches)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-1, INV-3, INV-5: an empty `issueIds` set is covered by every
 * running run — the card attaches to the smallest matching runId
 * rather than launching. The fixture that separates the pinned
 * empty-set reading from a "launch when nothing is listed" reading.
 */
function scenarioEmptyIssueCoverage(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { issueIds: [] }) },
    { type: "seedRun", run: run("r-2", { slug: "selector-a-group-001-x", issueIds: ["331"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const bound = runState(dirs, String(result?.runId));
  const launches = launchLog(dirs);

  // INV-1: whatever binds must legitimately cover the card — coverage
  // of an empty issue set is vacuous, so any bound run qualifies.
  out.record(
    "INV-1",
    (result?.outcome === "attached" || result?.outcome === "launched") &&
      stored?.state === "attached" &&
      stored.attachedRunId === result.runId &&
      legitimateBinding(bound, []),
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)}`,
  );
  // INV-3: every running run covers an empty card, so the card must
  // attach to r-2 — the only candidate — with zero launches.
  out.record(
    "INV-3",
    result?.outcome === "attached" &&
      result.runId === "r-2" &&
      result.launches === 0 &&
      stored?.attachedRunId === "r-2" &&
      launches.length === 0,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} launches=${JSON.stringify(launches)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
}

/**
 * INV-4, INV-5: a card whose recorded bound run is absent from the
 * registry is still an idempotent no-op — `already_attached` with a
 * null `runId`, `slugRelation: "none"`, zero launches and no ledger
 * writes. The seeded covering run tempts a re-deciding implementation
 * into rebinding instead of reporting the gate.
 */
function scenarioGhostBoundRun(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCard", card: card("c-1", { state: "attached", attachedRunId: "r-ghost" }) },
    { type: "seedRun", run: run("r-2", { slug: "selector-a-group-001-x", issueIds: ["331"] }) },
    { type: "reattach", cardId: "c-1" },
  ]);
  const result = stepValue(inst, 2) as ResultLike | undefined;
  const stored = cardState(dirs, "c-1");
  const launches = launchLog(dirs);

  out.record(
    "INV-4",
    result?.outcome === "already_attached" &&
      result.runId === null &&
      result.launches === 0 &&
      result.slugRelation === "none" &&
      stored?.state === "attached" &&
      stored.attachedRunId === "r-ghost" &&
      launches.length === 0,
    stepError(inst, "instance") || `result=${JSON.stringify(result)} card=${JSON.stringify(stored)} launches=${JSON.stringify(launches)}`,
  );
  const audit = journalFaithful(dirs, [result], 0);
  out.record("INV-5", audit.ok, stepError(inst, "instance") || audit.detail);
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
  const scratch = mkdtempSync(path.join(os.tmpdir(), "reattach-scenarios-"));
  try {
    scenarioIdentityOverSlug(path.join(scratch, "s1"), out);
    scenarioWrongIssuesSameSlug(path.join(scratch, "s2"), out);
    scenarioPrProof(path.join(scratch, "s3"), out);
    scenarioNonRunningCandidate(path.join(scratch, "s4"), out);
    scenarioIdempotentReattach(path.join(scratch, "s5"), out);
    scenarioReattachAcrossRestart(path.join(scratch, "s6"), out);
    scenarioStateGates(path.join(scratch, "s7"), out);
    scenarioCandidateSelection(path.join(scratch, "s8"), out);
    scenarioSupersetRunCoverage(path.join(scratch, "s9"), out);
    scenarioSingleSourceCoverage(path.join(scratch, "s10"), out);
    scenarioEmptyIssueCoverage(path.join(scratch, "s11"), out);
    scenarioGhostBoundRun(path.join(scratch, "s12"), out);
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
