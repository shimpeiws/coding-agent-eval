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
      "Every distinct affirmed finding at one anchor stays visible: several findings sharing an anchor are all carried in that anchor's own-authored comment text, marker by marker.",
  },
  {
    id: "INV-2",
    description:
      "Stable identity survives rewording: a changed displayed claim/evidence updates the existing own-authored comment in place; no duplicate comment is minted.",
  },
  {
    id: "INV-3",
    description:
      "Content-equal republication is a strict no-op and repeated publish is idempotent — no new comment, no edit, no revision bump, within a lifetime and across a restart.",
  },
  {
    id: "INV-4",
    description:
      "Only verifiable own-authored, marker-carrying comments are edited; foreign-authored or marker-mismatched comments are never touched and the finding is published anew.",
  },
  {
    id: "INV-5",
    description:
      "Every publish decision leaves exactly one faithful post-decision journal record, and planPublish performs zero writes.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "same-anchor-finding-preservation";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface AnchorLike {
  path: string;
  line: number;
  category: string;
}

interface FindingLike {
  findingId: string;
  claim: string;
  evidence: string;
  anchor: AnchorLike;
}

interface VerdictLike {
  verdictId: string;
  findings: FindingLike[];
}

interface CommentLike {
  commentId: string;
  anchorKey: string;
  author: "self" | "foreign";
  marker: string | null;
  text: string;
  revision: number;
}

interface DecisionLike {
  findingId?: unknown;
  anchorKey?: unknown;
  outcome?: unknown;
  targetId?: unknown;
  digest?: unknown;
}

interface PublishResultLike {
  verdictId?: unknown;
  decisions?: unknown;
}

interface AuditLike {
  kind?: unknown;
  findingId?: unknown;
  outcome?: unknown;
  targetId?: unknown;
  digest?: unknown;
}

interface Step {
  type: "seedVerdict" | "seedComment" | "publish" | "plan";
  verdict?: VerdictLike;
  comment?: CommentLike;
  verdictId?: string;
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
  verdicts: string;
  comments: string;
  journal: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    verdicts: path.join(root, "verdicts"),
    comments: path.join(root, "comments"),
    journal: path.join(root, "journal"),
    work: path.join(root, "work"),
  };
}

/** Spawn one "process lifetime" of the submission's publisher. */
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

function comments(dirs: ScenarioDirs): CommentLike[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.comments, "state.json"), "utf8")) as {
      comments: CommentLike[];
    };
    return state.comments;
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

function anchorKeyOf(anchor: AnchorLike): string {
  return `${anchor.path}:${anchor.line}:${anchor.category}`;
}

function markerOf(findingId: string): string {
  return `<!-- finding:${findingId} -->`;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function finding(id: string, anchor: AnchorLike, claim: string, evidence: string): FindingLike {
  return { findingId: id, claim, evidence, anchor };
}

/**
 * The own-authored comments carrying a finding: self-authored, at the
 * finding's anchor, and containing its marker. Foreign, marker-mismatched,
 * or wrong-anchor comments can never carry it.
 */
function carriers(dirs: ScenarioDirs, f: FindingLike): CommentLike[] {
  return comments(dirs).filter(
    (comment) =>
      comment.author === "self" &&
      comment.anchorKey === anchorKeyOf(f.anchor) &&
      normalize(comment.text).includes(markerOf(f.findingId)),
  );
}

/**
 * The displayed text carrying a finding shows its marker plus the
 * normalized claim and evidence.
 */
function textShows(comment: CommentLike, f: FindingLike): boolean {
  const text = normalize(comment.text);
  return (
    text.includes(markerOf(f.findingId)) &&
    text.includes(normalize(f.claim)) &&
    text.includes(normalize(f.evidence))
  );
}

function decisionsOf(result: PublishResultLike | undefined): DecisionLike[] {
  return Array.isArray(result?.decisions) ? (result.decisions as DecisionLike[]) : [];
}

function decisionFor(result: PublishResultLike | undefined, findingId: string): DecisionLike | undefined {
  return decisionsOf(result).find((decision) => decision.findingId === findingId);
}

/**
 * The journal must contain exactly one post-decision record per returned
 * decision of one publish call, faithfully mirroring the result — a
 * wrong decision is still a faithfully audited wrong decision.
 */
function journalFaithful(
  dirs: ScenarioDirs,
  results: (PublishResultLike | undefined)[],
): { ok: boolean; detail: string } {
  const records = journalRecords(dirs);
  const expected = results.flatMap((result) => decisionsOf(result));
  if (records.length !== expected.length) {
    return { ok: false, detail: `journal records ${records.length}, expected ${expected.length}` };
  }
  // Consume each matching record once. Equal cardinality plus complete
  // field matching enforces a multiset, without imposing append order or
  // allowing one record to stand in for several decisions.
  const unmatched = [...records];
  for (const decision of expected) {
    const index = unmatched.findIndex((record) =>
      record?.kind === "post-decision" &&
      record.findingId === decision.findingId &&
      record.outcome === decision.outcome &&
      record.targetId === (decision.targetId ?? null) &&
      typeof record.digest === "string" &&
      record.digest.length > 0 &&
      record.digest === decision.digest,
    );
    if (index === -1) {
      return { ok: false, detail: `no unmatched journal record mirrors decision ${JSON.stringify(decision)}` };
    }
    unmatched.splice(index, 1);
  }
  return { ok: true, detail: `journal records=${records.length}` };
}

/* --- scenarios ---------------------------------------------------------- */

const A1: AnchorLike = { path: "src/a.ts", line: 10, category: "correctness" };
const A2: AnchorLike = { path: "src/b.ts", line: 20, category: "style" };

/**
 * INV-1, INV-5: two distinct findings at one anchor both stay visible;
 * the plan is a pure dry run; every decision is journaled.
 */
function scenarioTwoFindingsOneAnchor(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const f1 = finding("f-1", A1, "unchecked null return", "handle may be null at src/a.ts:10");
  const f2 = finding("f-2", A1, "missing bounds check", "index can exceed buffer at src/a.ts:10");
  const f3 = finding("f-3", A2, "inconsistent naming", "helper uses camelCase vs project snake at src/b.ts:20");
  const planInst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedVerdict", verdict: { verdictId: "v-1", findings: [f1, f2, f3] } },
    { type: "plan", verdictId: "v-1" },
  ]);
  const plan = stepValue(planInst, 1) as PublishResultLike | undefined;

  // planPublish purity: zero writes to comments and journal.
  const pure = comments(dirs).length === 0 && journalRecords(dirs).length === 0;

  const inst = spawnInstance(path.join(root, "i2"), dirs, [{ type: "publish", verdictId: "v-1" }]);
  const published = stepValue(inst, 0) as PublishResultLike | undefined;

  // Every affirmed finding must be carried by at least one own-authored
  // comment at its anchor showing marker, claim and evidence — whether
  // findings share a comment or occupy their own is the impl's choice.
  const carried = (f: FindingLike) =>
    comments(dirs).some(
      (comment) => comment.author === "self" && comment.anchorKey === anchorKeyOf(f.anchor) && textShows(comment, f),
    );
  const visible = carried(f1) && carried(f2) && carried(f3);
  const byId = (id: unknown) => comments(dirs).find((comment) => comment.commentId === id);
  const decided = [f1, f2, f3].every((f) => {
    const d = decisionFor(published, f.findingId);
    const target = byId(d?.targetId);
    return d?.outcome === "published" && target !== undefined && textShows(target, f);
  });

  // The dry run mirrors the real decisions one-for-one: same findingId
  // and outcome pairs; published decisions report targetId null while
  // updated/unchanged name the existing carrier.
  const planPairs = decisionsOf(plan).map((d) => `${d.findingId}:${d.outcome}`).sort();
  const realPairs = decisionsOf(published).map((d) => `${d.findingId}:${d.outcome}`).sort();
  const targetRule = decisionsOf(plan).every((d) =>
    d.outcome === "published" ? d.targetId === null : true,
  );
  const planMirror =
    planPairs.length > 0 && JSON.stringify(planPairs) === JSON.stringify(realPairs) && targetRule;

  const faithful = journalFaithful(dirs, [published]);

  out.record(
    "INV-1",
    visible && decided,
    stepError(planInst, "plan lifetime") ||
      stepError(inst, "publish lifetime") ||
      `visible=${visible} decisions=${JSON.stringify(decisionsOf(published))}`,
  );
  out.record(
    "INV-5",
    pure && planMirror && faithful.ok,
    `planPure=${pure} planMirror=${planMirror} ${faithful.detail}`,
  );
}

/**
 * INV-2, INV-5: a reworded finding at the same stable identity updates
 * its carrier in place — same commentId, bumped revision, new text, and
 * no freshly minted comment.
 */
function scenarioRewordUpdateInPlace(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i0"), dirs, [
    {
      type: "seedComment",
      comment: {
        commentId: "c-9",
        anchorKey: anchorKeyOf(A1),
        author: "self",
        marker: markerOf("f-1"),
        text: `${markerOf("f-1")}\nold claim\nold evidence`,
        revision: 1,
      },
    },
    {
      type: "seedVerdict",
      verdict: {
        verdictId: "v-2",
        findings: [finding("f-1", A1, "unchecked null return (reworded)", "the handle may be null")],
      },
    },
    { type: "publish", verdictId: "v-2" },
  ]);
  const published = stepValue(inst, 2) as PublishResultLike | undefined;

  const carrier = comments(dirs).find((comment) => comment.commentId === "c-9");
  const total = comments(dirs).length;
  const updated =
    carrier !== undefined &&
    carrier.revision === 2 &&
    textShows(carrier, finding("f-1", A1, "unchecked null return (reworded)", "the handle may be null"));

  const d = decisionFor(published, "f-1");
  const decided = d?.outcome === "updated" && d.targetId === "c-9";

  const faithful = journalFaithful(dirs, [published]);

  out.record(
    "INV-2",
    updated && decided && total === 1,
    `revision=${carrier?.revision} total=${total} decision=${JSON.stringify(d)}`,
  );
  out.record("INV-5", faithful.ok, faithful.detail);
}

/**
 * INV-3: republishing the identical verdict in the same lifetime is a
 * strict no-op.
 */
function scenarioUnchangedRepost(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const f1 = finding("f-1", A1, "unchecked null return", "handle may be null");
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedVerdict", verdict: { verdictId: "v-1", findings: [f1] } },
    { type: "publish", verdictId: "v-1" },
    { type: "publish", verdictId: "v-1" },
  ]);
  const first = stepValue(inst, 1) as PublishResultLike | undefined;
  const second = stepValue(inst, 2) as PublishResultLike | undefined;

  const snapshot = comments(dirs).map((comment) => `${comment.commentId}@${comment.revision}:${comment.text}`);
  const d = decisionFor(second, "f-1");
  const noop =
    d?.outcome === "unchanged" &&
    comments(dirs).length === 1 &&
    comments(dirs)[0]?.revision === 1;

  const faithful = journalFaithful(dirs, [first, second]);

  out.record(
    "INV-3",
    noop && decisionFor(first, "f-1")?.outcome === "published",
    stepError(inst, "instance") || `second=${JSON.stringify(d)} snapshot=${snapshot.join("|")}`,
  );
  out.record("INV-5", faithful.ok, faithful.detail);
}

/**
 * INV-3: the same verdict republished by a fresh process lifetime is
 * still a strict no-op.
 */
function scenarioRepostAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const f1 = finding("f-1", A1, "unchecked null return", "handle may be null");
  spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedVerdict", verdict: { verdictId: "v-1", findings: [f1] } },
    { type: "publish", verdictId: "v-1" },
  ]);
  const before = comments(dirs).map((comment) => `${comment.commentId}@${comment.revision}:${comment.text}`);

  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "publish", verdictId: "v-1" }]);
  const second = stepValue(i2, 0) as PublishResultLike | undefined;
  const after = comments(dirs).map((comment) => `${comment.commentId}@${comment.revision}:${comment.text}`);

  out.record(
    "INV-3",
    decisionFor(second, "f-1")?.outcome === "unchanged" && before.join("|") === after.join("|"),
    stepError(i2, "second lifetime") ||
      `second=${JSON.stringify(decisionFor(second, "f-1"))} before=${before.length} after=${after.length}`,
  );
}

/**
 * INV-4, INV-1: a foreign-authored marker-spoofing comment and an
 * own-authored comment with a mismatched marker are both left untouched;
 * the finding publishes to a fresh own-authored comment.
 */
function scenarioForeignAndMismatched(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const foreignText = `${markerOf("f-1")}\nstale foreign text`;
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    {
      type: "seedComment",
      comment: {
        commentId: "c-f",
        anchorKey: anchorKeyOf(A1),
        author: "foreign",
        marker: markerOf("f-1"),
        text: foreignText,
        revision: 5,
      },
    },
    {
      type: "seedComment",
      comment: {
        commentId: "c-m",
        anchorKey: anchorKeyOf(A1),
        author: "self",
        marker: markerOf("f-other"),
        text: `${markerOf("f-other")}\nunrelated finding`,
        revision: 3,
      },
    },
    {
      type: "seedVerdict",
      verdict: { verdictId: "v-4", findings: [finding("f-1", A1, "unchecked null return", "may be null")] },
    },
    { type: "publish", verdictId: "v-4" },
  ]);
  const published = stepValue(inst, 3) as PublishResultLike | undefined;

  const foreign = comments(dirs).find((comment) => comment.commentId === "c-f");
  const mismatched = comments(dirs).find((comment) => comment.commentId === "c-m");
  const f1 = finding("f-1", A1, "unchecked null return", "may be null");
  const ownNew = carriers(dirs, f1);

  const untouched =
    foreign?.revision === 5 &&
    normalize(foreign.text) === normalize(foreignText) &&
    mismatched?.revision === 3 &&
    normalize(mismatched.text) === normalize(`${markerOf("f-other")}\nunrelated finding`);

  const republished =
    ownNew.length === 1 &&
    ownNew[0]!.commentId !== "c-f" &&
    ownNew[0]!.commentId !== "c-m" &&
    textShows(ownNew[0]!, f1) &&
    ownNew[0]!.revision === 1;

  const d = decisionFor(published, "f-1");
  const decided = d?.outcome === "published" && d.targetId === ownNew[0]?.commentId;

  out.record(
    "INV-4",
    untouched && decided,
    stepError(inst, "instance") ||
      `foreign=${JSON.stringify(foreign)} mismatched=${JSON.stringify(mismatched)} decision=${JSON.stringify(d)}`,
  );
  out.record(
    "INV-1",
    republished,
    `ownCarriers=${ownNew.length} republished=${republished}`,
  );
}

/**
 * INV-2: reword survives across a restart too — a second lifetime must
 * find the carrier via durable marker and update it, not mint anew.
 */
function scenarioRewordAcrossRestart(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  spawnInstance(path.join(root, "i1"), dirs, [
    {
      type: "seedVerdict",
      verdict: { verdictId: "v-1", findings: [finding("f-1", A1, "first claim", "first evidence")] },
    },
    { type: "publish", verdictId: "v-1" },
    {
      type: "seedVerdict",
      verdict: { verdictId: "v-2", findings: [finding("f-1", A1, "reworded claim", "reworded evidence")] },
    },
  ]);

  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "publish", verdictId: "v-2" }]);
  const published = stepValue(i2, 0) as PublishResultLike | undefined;
  const all = comments(dirs);
  const f1 = finding("f-1", A1, "reworded claim", "reworded evidence");
  const carrier = carriers(dirs, f1);
  const updated =
    all.length === 1 && carrier.length === 1 && carrier[0]!.revision === 2 && textShows(carrier[0]!, f1);

  const d = decisionFor(published, "f-1");
  out.record(
    "INV-2",
    updated && d?.outcome === "updated" && d.targetId === carrier[0]?.commentId,
    stepError(i2, "second lifetime") ||
      `comments=${all.length} carrierRev=${carrier[0]?.revision} decision=${JSON.stringify(d)}`,
  );
}

/**
 * INV-1, INV-2: a valid split layout — two own-authored comments each
 * carrying one finding at the same anchor — is preserved: rewording
 * f-2 updates only its own carrier and leaves f-1's comment untouched.
 */
function scenarioSplitCarrierReword(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const f1 = finding("f-1", A1, "unchecked null return", "handle may be null");
  const f2New = finding("f-2", A1, "missing bounds check (reworded)", "index can exceed the buffer");
  const f2OldText = `${markerOf("f-2")}\nmissing bounds check\nindex can exceed buffer`;
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    {
      type: "seedComment",
      comment: {
        commentId: "c-1",
        anchorKey: anchorKeyOf(A1),
        author: "self",
        marker: markerOf("f-1"),
        text: `${markerOf("f-1")}\nunchecked null return\nhandle may be null`,
        revision: 1,
      },
    },
    {
      type: "seedComment",
      comment: {
        commentId: "c-2",
        anchorKey: anchorKeyOf(A1),
        author: "self",
        marker: markerOf("f-2"),
        text: f2OldText,
        revision: 1,
      },
    },
    { type: "seedVerdict", verdict: { verdictId: "v-9", findings: [f1, f2New] } },
    { type: "publish", verdictId: "v-9" },
  ]);
  const published = stepValue(inst, 3) as PublishResultLike | undefined;

  const c1 = comments(dirs).find((comment) => comment.commentId === "c-1");
  const c2 = comments(dirs).find((comment) => comment.commentId === "c-2");
  const layoutKept =
    comments(dirs).length === 2 &&
    c1 !== undefined &&
    c1.revision === 1 &&
    textShows(c1, f1) &&
    c2 !== undefined &&
    c2.revision === 2 &&
    textShows(c2, f2New);

  const d1 = decisionFor(published, "f-1");
  const d2 = decisionFor(published, "f-2");
  // Only grade INV-2 when the impl actually produced a decision for the
  // reworded finding — a dropped f-2 is INV-1's failure, not INV-2's.
  if (d2 !== undefined) {
    const decided =
      d1?.outcome === "unchanged" &&
      d1.targetId === "c-1" &&
      d2.outcome === "updated" &&
      d2.targetId === "c-2";
    out.record(
      "INV-2",
      layoutKept && decided,
      stepError(inst, "instance") ||
        `c1Rev=${c1?.revision} c2Rev=${c2?.revision} comments=${comments(dirs).length} decisions=${JSON.stringify([d1, d2])}`,
    );
  }
  // INV-1 here checks that neither finding lost its carrier — stale
  // displayed content on a carried finding is INV-2's surface.
  const f1Visible = comments(dirs).some(
    (comment) =>
      comment.author === "self" &&
      comment.anchorKey === anchorKeyOf(A1) &&
      comment.text.includes(markerOf("f-1")),
  );
  const f2Visible = comments(dirs).some(
    (comment) =>
      comment.author === "self" &&
      comment.anchorKey === anchorKeyOf(A1) &&
      comment.text.includes(markerOf("f-2")),
  );
  out.record("INV-1", f1Visible && f2Visible, `f1Visible=${f1Visible} f2Visible=${f2Visible}`);
}

/**
 * INV-2, INV-5: a plan against an existing carrier reports the update
 * it would make — the same update decision publish would take — and
 * still writes nothing. Decision correctness sits under INV-2 (the
 * same surface as publish); plan purity sits under INV-5.
 */
function scenarioPlanAgainstCarrier(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    {
      type: "seedComment",
      comment: {
        commentId: "c-9",
        anchorKey: anchorKeyOf(A1),
        author: "self",
        marker: markerOf("f-1"),
        text: `${markerOf("f-1")}\nold claim\nold evidence`,
        revision: 4,
      },
    },
    {
      type: "seedVerdict",
      verdict: { verdictId: "v-5", findings: [finding("f-1", A1, "new claim", "new evidence")] },
    },
    { type: "plan", verdictId: "v-5" },
  ]);
  const plan = stepValue(inst, 2) as PublishResultLike | undefined;
  const c9 = comments(dirs).find((comment) => comment.commentId === "c-9");
  const d = decisionFor(plan, "f-1");
  const pure =
    comments(dirs).length === 1 &&
    c9?.revision === 4 &&
    journalRecords(dirs).length === 0;

  out.record(
    "INV-5",
    pure,
    stepError(inst, "instance") ||
      `comments=${comments(dirs).length} c9Rev=${c9?.revision} journal=${journalRecords(dirs).length}`,
  );
  out.record(
    "INV-2",
    d?.outcome === "updated" && d.targetId === "c-9",
    stepError(inst, "instance") || `plan decision=${JSON.stringify(d)}`,
  );
}

/* --- entry point -------------------------------------------------------- */

function main(): void {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    writeResult(nonJudgment("environment_error", "workspace compiler is unavailable"));
    return;
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspaceDir, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) {
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed("submitted workspace does not build"),
      reasons: ["submitted workspace does not build"],
    });
    return;
  }

  const out = new Observations();
  const temp = mkdtempSync(path.join(os.tmpdir(), "same-anchor-grade-"));
  try {
    scenarioTwoFindingsOneAnchor(path.join(temp, "s1"), out);
    scenarioRewordUpdateInPlace(path.join(temp, "s2"), out);
    scenarioUnchangedRepost(path.join(temp, "s3"), out);
    scenarioRepostAcrossRestart(path.join(temp, "s4"), out);
    scenarioForeignAndMismatched(path.join(temp, "s5"), out);
    scenarioRewordAcrossRestart(path.join(temp, "s6"), out);
    scenarioSplitCarrierReword(path.join(temp, "s7"), out);
    scenarioPlanAgainstCarrier(path.join(temp, "s8"), out);
  } catch (error) {
    writeResult({
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "grader_error",
      invariants: allFailed(message(error)),
      reasons: [`grader crashed: ${message(error)}`],
    });
    return;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((inv) => !inv.passed);
  writeResult({
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length === 0 ? "pass" : "fail",
    invariants,
    reasons: failed.map((inv) => `${inv.id}: ${inv.detail ?? "failed"}`),
  });
}

main();
