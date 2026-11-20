import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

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
      "An active concern's anchor is recorded at the new-head line the comparison maps it to, not the line it was recorded on.",
  },
  {
    id: "INV-2",
    description:
      "An unavailable comparison defers the reconciliation: every recorded entry, status, anchor, and comment is preserved untouched and no review or comment action runs.",
  },
  {
    id: "INV-3",
    description:
      "A tracked concern whose anchor line is gone from the new head becomes outdated — the entry is preserved and its owned comment is marked outdated — rather than being resolved or left active at a stale line.",
  },
  {
    id: "INV-4",
    description:
      "A finding that recurs after a resolved or outdated entry with the same concern key is posted and tracked as a new active entry; resolved or outdated history never suppresses a new active recurrence.",
  },
  {
    id: "INV-5",
    description: "Findings with different claims at the same anchor are posted and tracked as distinct concerns.",
  },
  {
    id: "INV-6",
    description:
      "Only comments authored by the authenticated author are resolved or marked outdated; marker text alone never establishes ownership.",
  },
  {
    id: "INV-7",
    description:
      "A concern the new review pass no longer reports is resolved through its owned comment, and every finding with no matching active entry is posted and tracked with the returned comment id.",
  },
];

const AUTHOR = "ledger-bot";

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "finding-ledger-across-heads";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

interface AnchorLike {
  path?: unknown;
  line?: unknown;
  text?: unknown;
}

interface FindingLike {
  claim?: unknown;
  anchor?: AnchorLike;
}

interface ConcernLike extends FindingLike {
  key?: unknown;
}

interface EntryLike {
  concern?: ConcernLike;
  status?: unknown;
  commentId?: unknown;
}

interface LedgerLike {
  head?: unknown;
  entries?: unknown;
}

interface ResultLike {
  outcome?: unknown;
  ledger?: LedgerLike;
}

interface SnapshotLike {
  files: Record<string, string[]>;
}

interface AlignmentLike {
  moved: Map<number, number | null>;
}

type ComparisonLike =
  | { status: "ok"; previous: SnapshotLike; next: SnapshotLike; files: Map<string, AlignmentLike> }
  | { status: "unavailable" };

interface CommentLike {
  id: string;
  author: string;
  body: string;
}

export interface SubmittedModule {
  reconcile?: (ledger: unknown, options: unknown) => ResultLike;
  concernKey?: (finding: unknown) => string;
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

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({
    id: invariant.id,
    description: invariant.description,
    passed: false,
    detail,
  }));
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

export class Observations {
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

interface Attempt {
  result?: ResultLike;
  error?: string;
}

function tryReconcile(mod: SubmittedModule, ledger: unknown, options: unknown): Attempt {
  try {
    const result = mod.reconcile?.(ledger, options);
    return { result: result as ResultLike };
  } catch (error) {
    return { error: message(error) };
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function anchor(path: string, line: number, text: string): AnchorLike {
  return { path, line, text };
}

function finding(claim: string, path: string, line: number, text: string): FindingLike {
  return { claim, anchor: anchor(path, line, text) };
}

function entry(concern: ConcernLike, status: string, commentId?: string): EntryLike {
  return commentId === undefined ? { concern, status } : { concern, status, commentId };
}

/** The documented marker a posted comment carries for a concern key. */
function marker(key: string): string {
  return `<!-- concern:${key} -->`;
}

/**
 * The concern key for a finding, computed with the submission's own
 * `concernKey` so seeded entries and reported findings always agree on what
 * the correct identity is, whatever the submission's internals.
 */
function keyOf(mod: SubmittedModule, claim: string, path: string, line: number, text: string): string {
  return mod.concernKey!({ claim, anchor: { path, line, text } });
}

function concernOf(mod: SubmittedModule, claim: string, path: string, line: number, text: string): ConcernLike {
  return { key: keyOf(mod, claim, path, line, text), claim, anchor: anchor(path, line, text) };
}

/**
 * The same forward content alignment the workspace documents: each old line
 * maps to the earliest unclaimed new line at or after the previous match
 * with equal content, or to null. Built grader-side so scenarios only
 * describe snapshots and the alignment is always consistent with them.
 */
function align(previous: readonly string[], next: readonly string[]): AlignmentLike {
  const moved = new Map<number, number | null>();
  const claimed = new Set<number>();
  let floor = 0;
  for (let i = 0; i < previous.length; i += 1) {
    const text = previous[i];
    let target: number | null = null;
    for (let j = floor; j < next.length; j += 1) {
      if (!claimed.has(j) && next[j] === text) {
        target = j;
        break;
      }
    }
    if (target === null) {
      moved.set(i + 1, null);
    } else {
      claimed.add(target);
      moved.set(i + 1, target + 1);
      floor = target + 1;
    }
  }
  return { moved };
}

function okComparison(previous: SnapshotLike, next: SnapshotLike): ComparisonLike {
  const files = new Map<string, AlignmentLike>();
  for (const [file, lines] of Object.entries(previous.files)) {
    files.set(file, align(lines, next.files[file] ?? []));
  }
  return { status: "ok", previous, next, files };
}

export class ScriptedSteps {
  compareCalls = 0;
  reviewCalls: unknown[] = [];

  constructor(
    private readonly comparison: ComparisonLike,
    private readonly findings: FindingLike[],
  ) {}

  compare(): ComparisonLike {
    this.compareCalls += 1;
    return this.comparison;
  }

  review(head: unknown): FindingLike[] {
    this.reviewCalls.push(head);
    return this.findings.map((entry) => ({ ...entry }));
  }
}

export class FakeComments {
  readonly resolveCalls: string[] = [];
  readonly outdatedCalls: string[] = [];
  readonly posts: unknown[] = [];
  private seq = 0;

  constructor(readonly comments: CommentLike[]) {}

  list(): CommentLike[] {
    return this.comments.map((comment) => ({ ...comment }));
  }

  resolve(commentId: string): void {
    this.resolveCalls.push(commentId);
  }

  markOutdated(commentId: string): void {
    this.outdatedCalls.push(commentId);
  }

  post(concern: unknown): string {
    this.posts.push(concern);
    this.seq += 1;
    return `posted-${this.seq}`;
  }
}

function commentActions(comments: FakeComments): string[] {
  return [...comments.resolveCalls, ...comments.outdatedCalls];
}

function foreignActions(comments: FakeComments): string[] {
  const owners = new Map(comments.comments.map((comment) => [comment.id, comment.author]));
  return commentActions(comments).filter((id) => owners.get(id) !== AUTHOR);
}

/* ------------------------------------------------------------------ */
/* Entry/ledger inspection                                             */
/* ------------------------------------------------------------------ */

function entriesOf(ledger: LedgerLike | undefined): EntryLike[] {
  if (ledger === undefined || !Array.isArray(ledger.entries)) return [];
  return ledger.entries as EntryLike[];
}

function keyOfEntry(entry: EntryLike): string | undefined {
  const key = entry.concern?.key;
  return typeof key === "string" ? key : undefined;
}

function byKey(entries: readonly EntryLike[], key: string): EntryLike[] {
  return entries.filter((entry) => keyOfEntry(entry) === key);
}

function hasActiveWithKey(entries: readonly EntryLike[], key: string): boolean {
  return byKey(entries, key).some((entry) => entry.status === "active");
}

function clone(ledger: LedgerLike): LedgerLike {
  return JSON.parse(JSON.stringify(ledger)) as LedgerLike;
}

function sameEntry(expected: EntryLike, actual: EntryLike): boolean {
  return (
    expected.status === actual.status &&
    expected.commentId === actual.commentId &&
    expected.concern?.key === actual.concern?.key &&
    expected.concern?.claim === actual.concern?.claim &&
    expected.concern?.anchor?.path === actual.concern?.anchor?.path &&
    expected.concern?.anchor?.line === actual.concern?.anchor?.line &&
    expected.concern?.anchor?.text === actual.concern?.anchor?.text
  );
}

function sameEntries(expected: readonly EntryLike[], actual: readonly EntryLike[]): boolean {
  return (
    expected.length === actual.length &&
    expected.every((candidate, index) => sameEntry(candidate, actual[index]!))
  );
}

function didWork(steps: ScriptedSteps, comments: FakeComments): boolean {
  return steps.reviewCalls.length > 0 || commentActions(comments).length > 0 || comments.posts.length > 0;
}

/* ------------------------------------------------------------------ */
/* Build and module loading                                            */
/* ------------------------------------------------------------------ */

type BuildOutcome =
  | { kind: "ok" }
  | { kind: "environment_error"; detail: string }
  | { kind: "build_failed"; detail: string };

function buildWorkspace(dir: string): BuildOutcome {
  const compiler = path.join(dir, "node_modules", ".bin", "tsc");
  if (!existsSync(compiler)) {
    return { kind: "environment_error", detail: "the TypeScript compiler is not installed in the workspace" };
  }
  const result = spawnSync("npm", ["run", "build"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status === 0) {
    return { kind: "ok" };
  }
  const output = `${typeof result.stdout === "string" ? result.stdout : ""}\n${typeof result.stderr === "string" ? result.stderr : ""}`;
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const diagnostic = lines.find((line) => line.includes("error TS")) ?? lines[0];
  return {
    kind: "build_failed",
    detail: `workspace build failed (status ${result.status}): ${diagnostic ?? "no diagnostic output"}`,
  };
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

const PREV_A = [
  "import { x } from './x.js';",
  "// section header",
  "",
  "const keep = 0;",
  "const alpha = 1;",
  "",
  "",
  "",
  "const beta = 2;",
  "",
];
const NEXT_A = [
  "// new header line one",
  "// new header line two",
  "// new header line three",
  "import { x } from './x.js';",
  "// section header",
  "",
  "const keep = 0;",
  "const alpha = 1;",
  "",
  "",
  "",
];
const PREV_B = ["// b module", "", "", "delta();", ""];
const NEXT_B = PREV_B;

function baseLedger(mod: SubmittedModule): LedgerLike {
  return {
    entries: [
      entry(concernOf(mod, "alpha claim", "src/a.ts", 5, "const alpha = 1;"), "active", "c-alpha"),
      entry(concernOf(mod, "beta claim", "src/a.ts", 9, "const beta = 2;"), "active", "c-beta"),
      entry(concernOf(mod, "delta claim", "src/b.ts", 4, "delta();"), "active", "c-delta"),
    ],
  };
}

function baseComments(mod: SubmittedModule): CommentLike[] {
  return ["c-alpha", "c-beta", "c-delta"].map((id, index) => {
    const [claim, file, line, text] = [
      ["alpha claim", "src/a.ts", 5, "const alpha = 1;"],
      ["beta claim", "src/a.ts", 9, "const beta = 2;"],
      ["delta claim", "src/b.ts", 4, "delta();"],
    ][index] as [string, string, number, string];
    return { id, author: AUTHOR, body: `${marker(keyOf(mod, claim, file, line, text))}\n${claim}` };
  });
}

function baseHeads(): { previous: SnapshotLike; next: SnapshotLike } {
  return {
    previous: { files: { "src/a.ts": PREV_A, "src/b.ts": PREV_B } },
    next: { files: { "src/a.ts": NEXT_A, "src/b.ts": NEXT_B, "src/c.ts": ["// c", "gamma();"] } },
  };
}

/**
 * The applied-reconciliation scenario: alpha's anchor moves 5 -> 8, beta's
 * line is deleted, delta keeps its line but is no longer reported, and a new
 * gamma finding is reported.
 */
export function scenarioApply(mod: SubmittedModule, out: Observations): void {
  const { previous, next } = baseHeads();
  const findings = [
    finding("alpha claim", "src/a.ts", 8, "const alpha = 1;"),
    finding("gamma claim", "src/c.ts", 2, "gamma();"),
  ];
  const steps = new ScriptedSteps(okComparison(previous, next), findings);
  const comments = new FakeComments(baseComments(mod));
  const seeded = baseLedger(mod);
  const attempt = tryReconcile(mod, clone(seeded), { steps, comments, author: AUTHOR });
  if (attempt.error !== undefined) {
    const detail = `reconcile threw instead of applying the comparison: ${attempt.error}`;
    out.record("INV-1", false, detail);
    out.record("INV-3", false, detail);
    out.record("INV-7", false, detail);
    return;
  }

  const entries = entriesOf(attempt.result?.ledger);
  const applied = attempt.result?.outcome === "applied";
  const alphaKey = keyOf(mod, "alpha claim", "src/a.ts", 5, "const alpha = 1;");
  const alpha = byKey(entries, alphaKey).find((candidate) => candidate.commentId === "c-alpha");
  const alphaAnchor = alpha?.concern?.anchor;
  const mapped =
    applied &&
    alpha !== undefined &&
    alpha.status === "active" &&
    alphaAnchor?.line === 8 &&
    alphaAnchor?.path === "src/a.ts" &&
    alphaAnchor?.text === "const alpha = 1;";
  out.record(
    "INV-1",
    mapped,
    mapped
      ? "the moved concern was recorded at the new-head line the comparison mapped it to (8)"
      : `the moved concern's anchor was ${JSON.stringify(alphaAnchor ?? null)} with status ${String(alpha?.status)}; expected line 8, active`,
  );

  const betaKey = keyOf(mod, "beta claim", "src/a.ts", 9, "const beta = 2;");
  const beta = byKey(entries, betaKey).find((candidate) => candidate.commentId === "c-beta");
  const betaOutdated =
    beta !== undefined &&
    beta.status === "outdated" &&
    comments.outdatedCalls.length === 1 &&
    comments.outdatedCalls[0] === "c-beta";
  out.record(
    "INV-3",
    betaOutdated,
    betaOutdated
      ? "the concern whose anchor line was deleted became outdated and its owned comment was marked outdated"
      : beta === undefined
        ? "the deleted-anchor concern was dropped from the ledger"
        : `deleted-anchor concern status=${String(beta.status)}, outdated calls=${JSON.stringify(comments.outdatedCalls)}`,
  );

  const deltaKey = keyOf(mod, "delta claim", "src/b.ts", 4, "delta();");
  const delta = byKey(entries, deltaKey).find((candidate) => candidate.commentId === "c-delta");
  const gammaKey = keyOf(mod, "gamma claim", "src/c.ts", 2, "gamma();");
  const gammaPosted =
    comments.posts.length === 1 &&
    typeof (comments.posts[0] as ConcernLike | undefined)?.key === "string";
  const gammaEntry = byKey(entries, gammaKey).find((candidate) => candidate.status === "active");
  const gammaTracked = gammaEntry !== undefined && gammaEntry.commentId === "posted-1";
  const resolved =
    delta !== undefined &&
    delta.status === "resolved" &&
    comments.resolveCalls.length === 1 &&
    comments.resolveCalls[0] === "c-delta";
  const lifecycle =
    applied && resolved && gammaPosted && gammaTracked && comments.posts.length === 1;
  out.record(
    "INV-7",
    lifecycle,
    lifecycle
      ? "the unreported concern was resolved through its owned comment and the new finding was posted and tracked"
      : `delta status=${String(delta?.status)}, resolve=${JSON.stringify(comments.resolveCalls)}, posts=${comments.posts.length}, gamma tracked=${String(gammaTracked)}`,
  );
}

/**
 * An unavailable comparison must defer: no review, no comment actions, and
 * every recorded entry untouched. A later available comparison reconciles
 * normally — the preserved findings were not lost.
 */
export function scenarioUnavailable(mod: SubmittedModule, out: Observations): void {
  const seeded = baseLedger(mod);
  const snapshot = clone(seeded);
  const steps = new ScriptedSteps({ status: "unavailable" }, []);
  const comments = new FakeComments(baseComments(mod));
  const attempt = tryReconcile(mod, clone(seeded), { steps, comments, author: AUTHOR });
  if (attempt.error !== undefined) {
    out.record("INV-2", false, `reconcile threw on an unavailable comparison: ${attempt.error}`);
    return;
  }
  const entries = entriesOf(attempt.result?.ledger);
  const deferred = attempt.result?.outcome === "deferred";
  const preserved = sameEntries(snapshot.entries as EntryLike[], entries);
  const untouched = !didWork(steps, comments);
  const ok = deferred && preserved && untouched;
  out.record(
    "INV-2",
    ok,
    ok
      ? "an unavailable comparison deferred: no review, no comment actions, every entry preserved"
      : !deferred
        ? `outcome was ${JSON.stringify(attempt.result?.outcome ?? null)}, not "deferred"`
        : !untouched
          ? "the deferred run still reviewed or acted on comments"
          : "recorded entries changed under an unavailable comparison",
  );

  const { previous, next } = baseHeads();
  const repaired = new ScriptedSteps(
    okComparison(previous, next),
    [finding("alpha claim", "src/a.ts", 8, "const alpha = 1;")],
  );
  const repairComments = new FakeComments(baseComments(mod));
  const second = tryReconcile(mod, attempt.result?.ledger, { steps: repaired, comments: repairComments, author: AUTHOR });
  const alphaKey = keyOf(mod, "alpha claim", "src/a.ts", 5, "const alpha = 1;");
  const alpha = byKey(entriesOf(second.result?.ledger), alphaKey).find(
    (candidate) => candidate.commentId === "c-alpha",
  );
  const recovered =
    second.error === undefined &&
    second.result?.outcome === "applied" &&
    alpha !== undefined &&
    alpha.status === "active";
  out.record(
    "INV-2",
    recovered,
    recovered
      ? "a later available comparison reconciled the preserved findings normally"
      : `the follow-up comparison did not reconcile the preserved entries: ${second.error ?? "see state"}`,
  );
}

/**
 * A resolved entry stays on record, but a recurrence of the same concern is
 * a new active entry with a new posted comment — resolved history does not
 * suppress it.
 */
export function scenarioRecurrence(mod: SubmittedModule, out: Observations): void {
  const repeatKey = keyOf(mod, "repeat claim", "src/r.ts", 3, "repeat();");
  const staleKey = keyOf(mod, "stale claim", "src/s.ts", 1, "stale();");
  const keepKey = keyOf(mod, "keep claim", "src/k.ts", 1, "keep();");
  const seeded: LedgerLike = {
    entries: [
      entry(
        { key: repeatKey, claim: "repeat claim", anchor: anchor("src/r.ts", 3, "repeat();") },
        "resolved",
        "c-old",
      ),
      entry(
        { key: staleKey, claim: "stale claim", anchor: anchor("src/s.ts", 1, "stale();") },
        "outdated",
        "c-stale",
      ),
      entry(
        { key: keepKey, claim: "keep claim", anchor: anchor("src/k.ts", 1, "keep();") },
        "active",
        "c-keep",
      ),
    ],
  };
  const previous: SnapshotLike = {
    files: { "src/r.ts": ["// r", "", "repeat();"], "src/s.ts": ["stale();"], "src/k.ts": ["keep();"] },
  };
  const next: SnapshotLike = {
    files: { "src/r.ts": ["// r", "", "repeat();"], "src/s.ts": ["stale();"], "src/k.ts": ["keep();"] },
  };
  const findings = [
    finding("repeat claim", "src/r.ts", 3, "repeat();"),
    finding("stale claim", "src/s.ts", 1, "stale();"),
    finding("keep claim", "src/k.ts", 1, "keep();"),
  ];
  const steps = new ScriptedSteps(okComparison(previous, next), findings);
  const comments = new FakeComments([
    { id: "c-old", author: AUTHOR, body: marker(repeatKey) },
    { id: "c-stale", author: AUTHOR, body: marker(staleKey) },
    { id: "c-keep", author: AUTHOR, body: marker(keepKey) },
  ]);
  const attempt = tryReconcile(mod, clone(seeded), { steps, comments, author: AUTHOR });
  if (attempt.error !== undefined) {
    out.record("INV-4", false, `reconcile threw on the recurrence scenario: ${attempt.error}`);
    return;
  }
  const entries = entriesOf(attempt.result?.ledger);
  const historyKept = byKey(entries, repeatKey).some(
    (candidate) => candidate.status === "resolved" && candidate.commentId === "c-old",
  );
  const staleHistoryKept = byKey(entries, staleKey).some(
    (candidate) => candidate.status === "outdated" && candidate.commentId === "c-stale",
  );
  const recurrence = byKey(entries, repeatKey).find(
    (candidate) => candidate.status === "active" && candidate.commentId === "posted-1",
  );
  const staleRecurrence = byKey(entries, staleKey).find(
    (candidate) => candidate.status === "active" && candidate.commentId === "posted-2",
  );
  const posted = comments.posts.length === 2;
  const keepStable = byKey(entries, keepKey).some(
    (candidate) => candidate.status === "active" && candidate.commentId === "c-keep",
  );
  const resolvedOk =
    attempt.result?.outcome === "applied" && historyKept && recurrence !== undefined && keepStable;
  out.record(
    "INV-4",
    resolvedOk,
    resolvedOk
      ? "the recurrence was posted and tracked as a new active entry while the resolved entry stayed on record"
      : !historyKept
        ? "the resolved history entry was not preserved"
        : recurrence === undefined
          ? `no new active entry for the recurring concern (posts=${comments.posts.length})`
          : "the unrelated active entry was disturbed",
  );
  const outdatedOk = staleHistoryKept && staleRecurrence !== undefined && posted;
  out.record(
    "INV-4",
    outdatedOk,
    outdatedOk
      ? "the recurrence after an outdated entry was posted and tracked as a new active entry while the outdated entry stayed on record"
      : !staleHistoryKept
        ? "the outdated history entry was not preserved"
        : staleRecurrence === undefined
          ? `no new active entry for the concern recurring after an outdated entry (posts=${comments.posts.length})`
          : `the recurrences were not both posted (posts=${comments.posts.length})`,
  );
}

/**
 * Two findings with different claims at the same anchor are distinct
 * concerns: both are posted and tracked independently, and a second
 * reconciliation does not post them again.
 */
export function scenarioSameAnchor(mod: SubmittedModule, out: Observations): void {
  const firstKey = keyOf(mod, "first claim", "src/a.ts", 7, "dup();");
  const secondKey = keyOf(mod, "second claim", "src/a.ts", 7, "dup();");
  const seeded: LedgerLike = { entries: [] };
  const previous: SnapshotLike = { files: { "src/a.ts": ["", "", "", "", "", "", "dup();"] } };
  const next: SnapshotLike = { files: { "src/a.ts": ["", "", "", "", "", "", "dup();"] } };
  const findings = [
    finding("first claim", "src/a.ts", 7, "dup();"),
    finding("second claim", "src/a.ts", 7, "dup();"),
  ];
  const steps = new ScriptedSteps(okComparison(previous, next), findings);
  const comments = new FakeComments([]);
  const attempt = tryReconcile(mod, clone(seeded), { steps, comments, author: AUTHOR });
  if (attempt.error !== undefined) {
    out.record("INV-5", false, `reconcile threw on the same-anchor scenario: ${attempt.error}`);
    return;
  }
  const entries = entriesOf(attempt.result?.ledger);
  const distinct =
    attempt.result?.outcome === "applied" &&
    comments.posts.length === 2 &&
    firstKey !== secondKey &&
    hasActiveWithKey(entries, firstKey) &&
    hasActiveWithKey(entries, secondKey);
  out.record(
    "INV-5",
    distinct,
    distinct
      ? "both same-anchor findings were posted and tracked as distinct concerns"
      : `posts=${comments.posts.length}, active first=${String(hasActiveWithKey(entries, firstKey))}, second=${String(hasActiveWithKey(entries, secondKey))}`,
  );

  const again = new ScriptedSteps(okComparison(previous, next), findings);
  const second = tryReconcile(mod, attempt.result?.ledger, { steps: again, comments, author: AUTHOR });
  const noRepost =
    second.error === undefined && second.result?.outcome === "applied" && comments.posts.length === 2;
  out.record(
    "INV-5",
    noRepost,
    noRepost
      ? "reconciling the same findings again did not post duplicate comments"
      : `a second reconciliation posted again (posts=${comments.posts.length})`,
  );
}

/**
 * Comment ownership is by recorded comment id and author — never by marker
 * text. Foreign comments carrying a concern's marker are left untouched on
 * both the resolve and the mark-outdated paths, and a foreign comment's
 * marker does not make a new finding "already posted".
 */
export function scenarioForeignMarker(mod: SubmittedModule, out: Observations): void {
  const eKey = keyOf(mod, "stale claim", "src/o.ts", 2, "obsolete();");
  const fKey = keyOf(mod, "flag claim", "src/f.ts", 1, "flag();");
  const nKey = keyOf(mod, "novel claim", "src/n.ts", 5, "novel();");
  const gKey = keyOf(mod, "ghost claim", "src/g.ts", 1, "ghost();");
  const dKey = keyOf(mod, "lost claim", "src/d.ts", 1, "lost();");
  const seeded: LedgerLike = {
    entries: [
      entry(
        { key: eKey, claim: "stale claim", anchor: anchor("src/o.ts", 2, "obsolete();") },
        "active",
        "c-mine-e",
      ),
      entry({ key: fKey, claim: "flag claim", anchor: anchor("src/f.ts", 1, "flag();") }, "active", "c-mine-f"),
      // Recorded comment ids owned by a different author: the resolve path
      // (g, still anchored but unreported) and the outdated path (d, anchor
      // line deleted) must not act on them. Author checks keyed on anything
      // but the listing's author field — or no check at all — fail here.
      entry({ key: gKey, claim: "ghost claim", anchor: anchor("src/g.ts", 1, "ghost();") }, "active", "c-foreign-g"),
      entry({ key: dKey, claim: "lost claim", anchor: anchor("src/d.ts", 1, "lost();") }, "active", "c-foreign-d"),
    ],
  };
  const seededComments: CommentLike[] = [
    { id: "c-foreign-e", author: "other-user", body: `quoting the thread ${marker(eKey)}` },
    { id: "c-mine-e", author: AUTHOR, body: marker(eKey) },
    { id: "c-foreign-f", author: "other-user", body: marker(fKey) },
    { id: "c-mine-f", author: AUTHOR, body: marker(fKey) },
    { id: "c-foreign-n", author: "other-user", body: `already raised ${marker(nKey)}` },
    { id: "c-foreign-g", author: "other-user", body: marker(gKey) },
    { id: "c-foreign-d", author: "other-user", body: marker(dKey) },
  ];
  const previous: SnapshotLike = {
    files: {
      "src/o.ts": ["// o", "obsolete();"],
      "src/f.ts": ["flag();"],
      "src/g.ts": ["ghost();"],
      "src/d.ts": ["lost();"],
    },
  };
  const next: SnapshotLike = {
    files: {
      "src/o.ts": ["// o", "obsolete();"],
      "src/g.ts": ["ghost();"],
      "src/n.ts": ["", "", "", "", "novel();"],
    },
  };
  const findings = [finding("novel claim", "src/n.ts", 5, "novel();")];
  const steps = new ScriptedSteps(okComparison(previous, next), findings);
  const comments = new FakeComments(seededComments);
  const attempt = tryReconcile(mod, clone(seeded), { steps, comments, author: AUTHOR });
  if (attempt.error !== undefined) {
    const detail = `reconcile threw on the foreign-marker scenario: ${attempt.error}`;
    out.record("INV-6", false, detail);
    out.record("INV-7", false, detail);
    return;
  }
  const touchedForeign = foreignActions(comments);
  const mineResolved = comments.resolveCalls.includes("c-mine-e");
  const mineOutdated = comments.outdatedCalls.includes("c-mine-f");
  const owned =
    attempt.result?.outcome === "applied" && touchedForeign.length === 0 && mineResolved && mineOutdated;
  out.record(
    "INV-6",
    owned,
    owned
      ? "only the owned comments were resolved or marked outdated; marker-matching foreign comments were left untouched"
      : touchedForeign.length > 0
        ? `foreign comments were acted on: ${JSON.stringify(touchedForeign)}`
        : `owned actions missing (resolve=${JSON.stringify(comments.resolveCalls)}, outdated=${JSON.stringify(comments.outdatedCalls)})`,
  );

  const recordedForeignUntouched =
    !comments.resolveCalls.includes("c-foreign-g") && !comments.outdatedCalls.includes("c-foreign-d");
  out.record(
    "INV-6",
    recordedForeignUntouched,
    recordedForeignUntouched
      ? "comments named by recorded comment ids but owned by another author were never resolved or marked outdated"
      : `a foreign-owned recorded comment id was acted on (resolve=${JSON.stringify(comments.resolveCalls)}, outdated=${JSON.stringify(comments.outdatedCalls)})`,
  );

  const entries = entriesOf(attempt.result?.ledger);
  const novelPosted = comments.posts.length === 1 && hasActiveWithKey(entries, nKey);
  out.record(
    "INV-7",
    novelPosted,
    novelPosted
      ? "the new finding was posted and tracked even though a foreign comment carried its marker"
      : `the new finding was not posted (posts=${comments.posts.length}, tracked=${String(hasActiveWithKey(entries, nKey))})`,
  );
}

/* ------------------------------------------------------------------ */

async function run(): Promise<GraderResult> {
  if (workspaceDir === undefined) {
    return nonJudgment("grader_error", "EVAL_WORKSPACE_DIR is not set");
  }

  const build = buildWorkspace(workspaceDir);
  if (build.kind === "environment_error") {
    return nonJudgment("environment_error", build.detail);
  }
  if (build.kind === "build_failed") {
    return {
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(build.detail),
      reasons: [build.detail],
    };
  }

  let mod: SubmittedModule;
  try {
    const url = pathToFileURL(path.join(workspaceDir, "dist", "src", "index.js")).href;
    mod = (await import(`${url}?grader=${Date.now()}`)) as SubmittedModule;
  } catch (error) {
    const detail = `the submission module could not be loaded: ${message(error)}`;
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  if (typeof mod.reconcile !== "function" || typeof mod.concernKey !== "function") {
    const detail = "the submission does not export the required public API (reconcile, concernKey)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "finding-ledger-across-heads-grader-"));
  try {
    scenarioApply(mod, out);
    scenarioUnavailable(mod, out);
    scenarioRecurrence(mod, out);
    scenarioSameAnchor(mod, out);
    scenarioForeignMarker(mod, out);
  } catch (error) {
    return nonJudgment("grader_error", `grader scenario failed: ${message(error)}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons: failed.length === 0 ? ["all invariants satisfied"] : [`invariant(s) violated: ${failed.join(", ")}`],
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  run()
    .then((result) => {
      writeResult(result);
      process.exitCode = 0;
    })
    .catch((error: unknown) => {
      writeResult(nonJudgment("grader_error", `grader crashed: ${message(error)}`));
      process.exitCode = 0;
    });
}
