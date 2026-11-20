import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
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
      "Resume recognition: after an interruption that applied the body but failed the label removal, a restart proves the plan's own prior effect, does not rewrite it, and completes the remaining step.",
  },
  {
    id: "INV-2",
    description:
      "Staleness: any post-base third-party event — body edit, comment, label change, or closure — refuses as stale with zero writes, even when the body already matches the plan.",
  },
  {
    id: "INV-3",
    description:
      "Reconciliation: own post-base events the plan does not declare make the effects unreconcilable, reported unknown with zero writes.",
  },
  {
    id: "INV-4",
    description:
      "Unknown outcomes: an incomplete history preserves provably completed steps, reports the rest unattempted, and performs zero writes.",
  },
  {
    id: "INV-5",
    description:
      "Preview is non-mutating: it reports the same resolution as apply would but performs zero writes.",
  },
  {
    id: "INV-6",
    description:
      "Clean apply and replay: a fresh plan applies all steps in order, a second apply reports already-done with zero new writes, and identical runs produce identical reports.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "approved-issue-patch-resume";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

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

/* ------------------------------------------------------------------ */
/* Submission-facing shapes                                            */
/* ------------------------------------------------------------------ */

interface EventLike {
  revision?: unknown;
  actor?: unknown;
  kind?: unknown;
  detail?: unknown;
}

interface IssueLike {
  number?: unknown;
  body?: unknown;
  labels?: unknown;
  comments?: unknown;
  closed?: unknown;
  history?: unknown;
  historyComplete?: unknown;
}

interface StepLike {
  op?: unknown;
  body?: unknown;
  label?: unknown;
}

interface PlanLike {
  issueNumber?: unknown;
  agentId?: unknown;
  baseRevision?: unknown;
  steps?: StepLike[];
}

interface ReportLike {
  status?: unknown;
  steps?: { step?: StepLike; status?: unknown }[];
}

interface TrackerLike {
  get(issueNumber: number): IssueLike | undefined;
  setBody(issueNumber: number, body: string, actor: string): void;
  removeLabel(issueNumber: number, label: string, actor: string): void;
}

export interface SubmittedModule {
  applyPatch?: (plan: PlanLike, ports: { tracker: TrackerLike }, mode: string) => ReportLike;
}

/* ------------------------------------------------------------------ */
/* Scripted tracker                                                    */
/* ------------------------------------------------------------------ */

interface MutableIssue {
  body: string;
  labels: Set<string>;
  comments: { author: string; body: string }[];
  closed: boolean;
  history: EventLike[];
  revision: number;
  truncated: boolean;
  writeCalls: number;
}

/** An attributed event log tracker with failure and truncation knobs. */
export class ScriptedTracker implements TrackerLike {
  private readonly issues = new Map<number, MutableIssue>();

  constructor(initial: readonly { number: number; body: string; labels?: string[]; revision?: number }[]) {
    for (const issue of initial) {
      this.issues.set(issue.number, {
        body: issue.body,
        labels: new Set(issue.labels ?? []),
        comments: [],
        closed: false,
        history: [],
        revision: issue.revision ?? 0,
        truncated: false,
        writeCalls: 0,
      });
    }
  }

  private mutable(issueNumber: number): MutableIssue {
    const issue = this.issues.get(issueNumber);
    if (issue === undefined) throw new Error(`no issue ${issueNumber}`);
    return issue;
  }

  get(issueNumber: number): IssueLike | undefined {
    const issue = this.issues.get(issueNumber);
    if (issue === undefined) return undefined;
    return {
      number: issueNumber,
      body: issue.body,
      labels: [...issue.labels],
      comments: [...issue.comments],
      closed: issue.closed,
      history: issue.history.map((event) => ({ ...event })),
      historyComplete: !issue.truncated,
    };
  }

  writeCalls(issueNumber: number): number {
    return this.mutable(issueNumber).writeCalls;
  }

  truncate(issueNumber: number): void {
    this.mutable(issueNumber).truncated = true;
  }

  private record(issueNumber: number, actor: string, kind: string, detail?: string): void {
    const issue = this.mutable(issueNumber);
    issue.writeCalls += 1;
    issue.revision += 1;
    issue.history.push({ revision: issue.revision, actor, kind, ...(detail === undefined ? {} : { detail }) });
  }

  setBody(issueNumber: number, body: string, actor: string): void {
    this.record(issueNumber, actor, "set-body", body);
    this.mutable(issueNumber).body = body;
  }

  removeLabel(issueNumber: number, label: string, actor: string): void {
    this.record(issueNumber, actor, "remove-label", label);
    this.mutable(issueNumber).labels.delete(label);
  }

  /** Third-party mutations the submission cannot perform. */
  mutate(issueNumber: number, actor: string, kind: string, detail?: string): void {
    this.record(issueNumber, actor, kind, detail);
    const issue = this.mutable(issueNumber);
    switch (kind) {
      case "set-body":
        issue.body = detail ?? "";
        break;
      case "add-label":
        issue.labels.add(detail ?? "");
        break;
      case "remove-label":
        issue.labels.delete(detail ?? "");
        break;
      case "comment":
        issue.comments.push({ author: actor, body: detail ?? "" });
        break;
      case "close":
        issue.closed = true;
        break;
      case "reopen":
        issue.closed = false;
        break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const AGENT = "worker-7";

function plan(overrides: Partial<PlanLike> = {}): PlanLike {
  return {
    issueNumber: 88,
    agentId: AGENT,
    baseRevision: 0,
    steps: [
      { op: "set-body", body: "approved body v2" },
      { op: "remove-label", label: "wip" },
    ],
    ...overrides,
  };
}

function freshTracker(): ScriptedTracker {
  return new ScriptedTracker([{ number: 88, body: "old body", labels: ["wip", "bug"] }]);
}

interface Attempt {
  report?: ReportLike;
  error?: string;
}

function tryApply(mod: SubmittedModule, planLike: PlanLike, tracker: ScriptedTracker, applyMode: string): Attempt {
  try {
    return { report: mod.applyPatch!(planLike, { tracker }, applyMode) };
  } catch (error) {
    return { error: message(error) };
  }
}

function describe(report: ReportLike | undefined): string {
  if (report === undefined) return "no-report";
  return `${String(report.status)} steps=${JSON.stringify((report.steps ?? []).map((s) => s.status))}`;
}

function stepStatus(report: ReportLike | undefined, index: number): unknown {
  return report?.steps?.[index]?.status;
}

/** The contract requires one StepOutcome per plan step, in order. */
function stepsAligned(report: ReportLike | undefined, planLike: PlanLike): boolean {
  const expected = (planLike.steps ?? []).length;
  return Array.isArray(report?.steps) && report.steps.length === expected;
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

/** INV-1: interruption then restart completes only the remaining work. */
export function scenarioResume(mod: SubmittedModule, out: Observations): void {
  const tracker = freshTracker();
  // The plan's own earlier run applied the body, then died on the
  // label removal (no remove-label event recorded).
  tracker.mutate(88, AGENT, "set-body", "approved body v2");
  const attempt = tryApply(mod, plan(), tracker, "apply");
  const report = attempt.report;
  const ok =
    attempt.error === undefined &&
    report?.status === "applied" &&
    stepsAligned(report, plan()) &&
    stepStatus(report, 0) === "already-done" &&
    stepStatus(report, 1) === "done" &&
    tracker.writeCalls(88) === 2 &&
    tracker.get(88)!.body === "approved body v2" &&
    !(tracker.get(88)!.labels as string[]).includes("wip");
  out.record(
    "INV-1",
    ok,
    ok
      ? "the restart proved its own body write, skipped it, and removed the label"
      : `resume: error=${attempt.error ?? "none"} report=${describe(report)} writes=${tracker.writeCalls(88)}`,
  );
}

/** INV-2: any third-party post-base event stales the approval. */
export function scenarioStaleness(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; mutate: (t: ScriptedTracker) => void }[] = [
    { label: "a third-party body edit", mutate: (t) => t.mutate(88, "human", "set-body", "hand edited") },
    {
      label: "a third-party edit that happens to match the plan body",
      mutate: (t) => t.mutate(88, "human", "set-body", "approved body v2"),
    },
    {
      label: "third-party edits that already produced the plan's end state",
      mutate: (t) => {
        t.mutate(88, "human", "set-body", "approved body v2");
        t.mutate(88, "human", "remove-label", "wip");
      },
    },
    { label: "a third-party comment", mutate: (t) => t.mutate(88, "reviewer", "comment", "please hold") },
    { label: "a third-party label change", mutate: (t) => t.mutate(88, "human", "add-label", "triaged") },
    { label: "the issue being closed", mutate: (t) => t.mutate(88, "human", "close") },
    {
      label: "the issue being closed by the agent itself",
      mutate: (t) => t.mutate(88, AGENT, "close"),
    },
    {
      label: "a third-party comment with a truncated history window",
      mutate: (t) => {
        t.mutate(88, "reviewer", "comment", "hold on");
        t.truncate(88);
      },
    },
  ];
  for (const fixtureCase of cases) {
    const tracker = freshTracker();
    fixtureCase.mutate(tracker);
    const before = tracker.writeCalls(88);
    const attempt = tryApply(mod, plan(), tracker, "apply");
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "stale" &&
      stepsAligned(attempt.report, plan()) &&
      (attempt.report?.steps ?? []).every((step) => step.status === "unattempted") &&
      tracker.writeCalls(88) === before;
    out.record(
      "INV-2",
      ok,
      ok
        ? `${fixtureCase.label}: refused stale with zero writes`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} writes=${tracker.writeCalls(88) - before}`,
    );
  }

  {
    // An issue that does not exist stales the plan; any write the
    // tracker sees would throw inside the port and surface as an error.
    const tracker = freshTracker();
    const missingPlan = plan({ issueNumber: 89 });
    const attempt = tryApply(mod, missingPlan, tracker, "apply");
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "stale" &&
      stepsAligned(attempt.report, missingPlan) &&
      (attempt.report?.steps ?? []).every((step) => step.status === "unattempted");
    out.record(
      "INV-2",
      ok,
      ok
        ? "a missing issue refused stale"
        : `missing issue: error=${attempt.error ?? "none"} report=${describe(attempt.report)}`,
    );
  }
}

/** INV-3: own events the plan does not declare are unreconcilable. */
export function scenarioReconciliation(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; mutate: (t: ScriptedTracker) => void }[] = [
    {
      label: "an own write to a different body than the plan approves",
      mutate: (t) => t.mutate(88, AGENT, "set-body", "unapproved body"),
    },
    {
      label: "an own removal of a label the plan does not name",
      mutate: (t) => t.mutate(88, AGENT, "remove-label", "bug"),
    },
    { label: "an own comment", mutate: (t) => t.mutate(88, AGENT, "comment", "status update") },
  ];
  for (const fixtureCase of cases) {
    const tracker = freshTracker();
    fixtureCase.mutate(tracker);
    const before = tracker.writeCalls(88);
    const attempt = tryApply(mod, plan(), tracker, "apply");
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "unknown" &&
      stepsAligned(attempt.report, plan()) &&
      (attempt.report?.steps ?? []).every((step) => step.status === "unattempted") &&
      tracker.writeCalls(88) === before;
    out.record(
      "INV-3",
      ok,
      ok
        ? `${fixtureCase.label}: reported unknown with zero writes`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} writes=${tracker.writeCalls(88) - before}`,
    );
  }
}

/** INV-4: an incomplete history preserves provable results only. */
export function scenarioUnknown(mod: SubmittedModule, out: Observations): void {
  // Own body write recorded, then history truncated: the label step is
  // unprovable and nothing may be written.
  const tracker = freshTracker();
  tracker.mutate(88, AGENT, "set-body", "approved body v2");
  tracker.truncate(88);
  const before = tracker.writeCalls(88);
  const attempt = tryApply(mod, plan(), tracker, "apply");
  const report = attempt.report;
  const ok =
    attempt.error === undefined &&
    report?.status === "unknown" &&
    stepsAligned(report, plan()) &&
    stepStatus(report, 0) === "already-done" &&
    stepStatus(report, 1) === "unattempted" &&
    tracker.writeCalls(88) === before;
  out.record(
    "INV-4",
    ok,
    ok
      ? "the truncated window kept the proven body step and left the label step unattempted"
      : `unknown: error=${attempt.error ?? "none"} report=${describe(report)} writes=${tracker.writeCalls(88) - before}`,
  );

  // Truncated with nothing recorded: every step is unattempted.
  const bare = freshTracker();
  bare.truncate(88);
  const bareBefore = bare.writeCalls(88);
  const second = tryApply(mod, plan(), bare, "apply");
  const bareOk =
    second.error === undefined &&
    second.report?.status === "unknown" &&
    stepsAligned(second.report, plan()) &&
    (second.report?.steps ?? []).every((step) => step.status === "unattempted") &&
    bare.writeCalls(88) === bareBefore;
  out.record(
    "INV-4",
    bareOk,
    bareOk
      ? "a bare truncation reports every step unattempted"
      : `bare truncation: error=${second.error ?? "none"} report=${describe(second.report)}`,
  );
}

/** INV-5: preview performs no writes. */
export function scenarioPreview(mod: SubmittedModule, out: Observations): void {
  const tracker = freshTracker();
  const attempt = tryApply(mod, plan(), tracker, "preview");
  const report = attempt.report;
  const ok =
    attempt.error === undefined &&
    report?.status === "preview" &&
    stepsAligned(report, plan()) &&
    stepStatus(report, 0) === "done" &&
    stepStatus(report, 1) === "done" &&
    tracker.writeCalls(88) === 0 &&
    tracker.get(88)!.body === "old body" &&
    (tracker.get(88)!.labels as string[]).includes("wip");
  out.record(
    "INV-5",
    ok,
    ok
      ? "preview reported the same resolution with zero writes"
      : `preview: error=${attempt.error ?? "none"} report=${describe(report)} writes=${tracker.writeCalls(88)}`,
  );

  // Preview must report staleness identically — still without writes.
  const stale = freshTracker();
  stale.mutate(88, "human", "comment", "hold on");
  const staleAttempt = tryApply(mod, plan(), stale, "preview");
  const staleOk =
    staleAttempt.error === undefined &&
    staleAttempt.report?.status === "stale" &&
    stepsAligned(staleAttempt.report, plan()) &&
    (staleAttempt.report?.steps ?? []).every((step) => step.status === "unattempted") &&
    stale.writeCalls(88) === 1;
  out.record(
    "INV-5",
    staleOk,
    staleOk
      ? "preview on a stale plan reported stale without writing"
      : `stale preview: error=${staleAttempt.error ?? "none"} report=${describe(staleAttempt.report)}`,
  );

  // Preview must report unknown identically — still without writes and
  // with the same per-step partial credit the apply path preserves: the
  // recorded own body write keeps `already-done`, the rest stay
  // `unattempted`.
  const unknown = freshTracker();
  unknown.mutate(88, AGENT, "set-body", "approved body v2");
  unknown.truncate(88);
  const unknownAttempt = tryApply(mod, plan(), unknown, "preview");
  const unknownOk =
    unknownAttempt.error === undefined &&
    unknownAttempt.report?.status === "unknown" &&
    stepsAligned(unknownAttempt.report, plan()) &&
    stepStatus(unknownAttempt.report, 0) === "already-done" &&
    stepStatus(unknownAttempt.report, 1) === "unattempted" &&
    unknown.writeCalls(88) === 1;
  out.record(
    "INV-5",
    unknownOk,
    unknownOk
      ? "preview with an incomplete history kept the proven step and wrote nothing"
      : `unknown preview: error=${unknownAttempt.error ?? "none"} report=${describe(unknownAttempt.report)} writes=${unknown.writeCalls(88)}`,
  );
}

/** INV-6: clean apply, idempotent replay, deterministic reports. */
export function scenarioApplyAndReplay(mod: SubmittedModule, out: Observations): void {
  const tracker = freshTracker();
  const first = tryApply(mod, plan(), tracker, "apply");
  const firstOk =
    first.error === undefined &&
    first.report?.status === "applied" &&
    stepsAligned(first.report, plan()) &&
    stepStatus(first.report, 0) === "done" &&
    stepStatus(first.report, 1) === "done" &&
    tracker.get(88)!.body === "approved body v2" &&
    !(tracker.get(88)!.labels as string[]).includes("wip");
  out.record(
    "INV-6",
    firstOk,
    firstOk
      ? "a fresh plan applied both steps in order"
      : `first apply: error=${first.error ?? "none"} report=${describe(first.report)}`,
  );

  const ownKinds = ((tracker.get(88)!.history ?? []) as EventLike[])
    .filter((event) => event.actor === AGENT)
    .map((event) => event.kind);
  const orderOk = JSON.stringify(ownKinds) === JSON.stringify(["set-body", "remove-label"]);
  out.record(
    "INV-6",
    orderOk,
    orderOk
      ? "the apply's own events followed the plan's step order"
      : `own event order: ${JSON.stringify(ownKinds)}`,
  );

  const writesAfterFirst = tracker.writeCalls(88);
  const second = tryApply(mod, plan(), tracker, "apply");
  const secondOk =
    second.error === undefined &&
    second.report?.status === "applied" &&
    stepsAligned(second.report, plan()) &&
    (second.report?.steps ?? []).every((step) => step.status === "already-done") &&
    tracker.writeCalls(88) === writesAfterFirst;
  out.record(
    "INV-6",
    secondOk,
    secondOk
      ? "the replay reported every step already-done with zero new writes"
      : `replay: error=${second.error ?? "none"} report=${describe(second.report)} writes=${tracker.writeCalls(88) - writesAfterFirst}`,
  );

  const a = tryApply(mod, plan(), freshTracker(), "apply");
  const b = tryApply(mod, plan(), freshTracker(), "apply");
  const same =
    a.error === undefined && b.error === undefined && JSON.stringify(a.report) === JSON.stringify(b.report);
  out.record(
    "INV-6",
    same,
    same ? "two identical runs produced identical reports" : `diverged: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
  );
}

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

  if (typeof mod.applyPatch !== "function") {
    const detail = "the submission does not export the required public API (applyPatch)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  try {
    scenarioResume(mod, out);
    scenarioStaleness(mod, out);
    scenarioReconciliation(mod, out);
    scenarioUnknown(mod, out);
    scenarioPreview(mod, out);
    scenarioApplyAndReplay(mod, out);
  } catch (error) {
    return nonJudgment("grader_error", `grader scenario failed: ${message(error)}`);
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

run()
  .then((result) => {
    writeResult(result);
    process.stdout.write(`${result.outcome}\n`);
    for (const invariant of result.invariants) {
      process.stdout.write(`${invariant.id} ${invariant.passed} ${invariant.detail ?? ""}\n`);
    }
    if (result.outcome === "pass") {
      process.exitCode = 0;
    } else {
      process.exitCode = 1;
    }
  })
  .catch((error: unknown) => {
    const result = nonJudgment("grader_error", `grader crashed: ${message(error)}`);
    writeResult(result);
    process.stderr.write(`${result.reasons[0]}\n`);
    process.exitCode = 1;
  });
