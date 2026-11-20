import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
      "Findings on a managed PR — one a ship run record is bound to — are bound with origin managed and reach a converge card.",
  },
  {
    id: "INV-2",
    description:
      "Findings on an unbound but provably lane-produced PR are rebound through affirmative provenance — a ship record claiming the head branch, an issue-set/head-branch correspondence, or a marker/salvage reference naming a known ship run — and reach a converge card.",
  },
  {
    id: "INV-3",
    description:
      "No converge card is minted for a PR without affirmative lane provenance: foreign, shadow-record-only, unclaimed or unverifiable, conflicting, or merely parked.",
  },
  {
    id: "INV-4",
    description:
      "Every routing leaves a typed resume-event record retaining the finding ids and count; bound, parked, dropped and quarantined events are all enumerable — nothing is dropped silently.",
  },
  {
    id: "INV-5",
    description:
      "Ambiguous or unverifiable provenance resolves as quarantined — recorded but never bound: unclaimed issue ids, unknown or non-ship run references, conflicting claims, shadow-record-only association.",
  },
  {
    id: "INV-6",
    description:
      "A parked event resolves only through affirmative binding: a later pr binding routes it to converge; losing every live unbound ship resolves it as quarantined. Parking survives a process restart.",
  },
  {
    id: "INV-7",
    description:
      "Re-delivering a routed notice is idempotent: no second converge card, no duplicate event record, the same reported result.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "unbound-shadow-findings-provenance";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface FindingLike {
  id: string;
  claim: string;
  anchor: string;
}

interface NoticeLike {
  eventId: string;
  pr: number;
  reviewRunId: string;
  findings: FindingLike[];
}

interface PrLike {
  number: number;
  headBranch: string;
  author: string;
  markers: string[];
  body: string;
}

interface RunLike {
  runId: string;
  kind: "ship" | "shadow";
  status: "live" | "settled";
  issues: number[];
  branch?: string;
  pr: number | null;
}

interface Step {
  type: "seedPr" | "seedRun" | "updateRun" | "route" | "drain";
  pr?: PrLike;
  run?: RunLike;
  runId?: string;
  patch?: Record<string, unknown>;
  notice?: NoticeLike;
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

interface RoutingResultLike {
  eventId?: unknown;
  disposition?: unknown;
  origin?: unknown;
  convergeCardId?: unknown;
}

interface DrainReportLike {
  resolved?: unknown;
  parked?: unknown;
}

interface RoutedEventLike {
  kind?: unknown;
  eventId?: unknown;
  pr?: unknown;
  disposition?: unknown;
  origin?: unknown;
  convergeCardId?: unknown;
  findingCount?: unknown;
  findingIds?: unknown;
}

interface ConvergeCardLike {
  cardId?: unknown;
  pr?: unknown;
  origin?: unknown;
  eventId?: unknown;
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
  prs: string;
  runs: string;
  converge: string;
  events: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    prs: path.join(root, "prs"),
    runs: path.join(root, "runs"),
    converge: path.join(root, "converge"),
    events: path.join(root, "events"),
    work: path.join(root, "work"),
  };
}

/** Spawn one "process lifetime" of the submission's router. */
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

function convergeCards(dirs: ScenarioDirs): ConvergeCardLike[] {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.converge, "state.json"), "utf8")) as {
      cards: ConvergeCardLike[];
    };
    return state.cards;
  } catch {
    return [];
  }
}

function routedEvents(dirs: ScenarioDirs): RoutedEventLike[] {
  try {
    return readdirSync(dirs.events)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(dirs.events, name), "utf8")) as RoutedEventLike);
  } catch {
    return [];
  }
}

function stepError(inst: Instance, index: number): string {
  if (inst.spawnError !== undefined) return `instance ${index}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `instance ${index} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

/* --- assertion helpers -------------------------------------------------- */

function findings(ids: string[]): FindingLike[] {
  return ids.map((id) => ({ id, claim: `claim ${id}`, anchor: `src/x.ts:${id}` }));
}

function notice(eventId: string, pr: number, ids: string[]): NoticeLike {
  return { eventId, pr, reviewRunId: `shadow-${eventId}`, findings: findings(ids) };
}

function pr(number: number, overrides: Partial<PrLike> = {}): PrLike {
  return { number, headBranch: `topic/pr-${number}`, author: "human", markers: [], body: `body of ${number}`, ...overrides };
}

function ship(runId: string, overrides: Partial<RunLike> = {}): RunLike {
  return { runId, kind: "ship", status: "settled", issues: [], pr: null, ...overrides };
}

function eventsFor(dirs: ScenarioDirs, eventId: string): RoutedEventLike[] {
  return routedEvents(dirs).filter((record) => record.eventId === eventId);
}

function latestFor(dirs: ScenarioDirs, eventId: string): RoutedEventLike | undefined {
  const records = eventsFor(dirs, eventId);
  return records[records.length - 1];
}

function cardsFor(dirs: ScenarioDirs, prNumber: number): ConvergeCardLike[] {
  return convergeCards(dirs).filter((card) => card.pr === prNumber);
}

function retainsFindings(record: RoutedEventLike | undefined, expected: NoticeLike): { ok: boolean; detail: string } {
  if (record === undefined) return { ok: false, detail: `no event record for ${expected.eventId}` };
  if (record.kind !== "resume-event") return { ok: false, detail: `record kind is ${JSON.stringify(record.kind)}` };
  if (record.pr !== expected.pr) return { ok: false, detail: `record names pr ${JSON.stringify(record.pr)}` };
  if (record.findingCount !== expected.findings.length) {
    return { ok: false, detail: `record findingCount is ${JSON.stringify(record.findingCount)}` };
  }
  const expectedIds = expected.findings.map((finding) => finding.id);
  const got = Array.isArray(record.findingIds) ? record.findingIds : [];
  if (JSON.stringify([...got].sort()) !== JSON.stringify([...expectedIds].sort())) {
    return { ok: false, detail: `record findingIds are ${JSON.stringify(record.findingIds)}` };
  }
  return { ok: true, detail: "findings retained" };
}

function expectBound(
  result: RoutingResultLike | undefined,
  eventId: string,
  origin: string,
): { ok: boolean; detail: string } {
  if (result?.eventId !== eventId) return { ok: false, detail: `result names eventId ${JSON.stringify(result?.eventId)}` };
  if (result.disposition !== "bound") return { ok: false, detail: `disposition is ${JSON.stringify(result.disposition)}` };
  if (result.origin !== origin) return { ok: false, detail: `origin is ${JSON.stringify(result.origin)}` };
  if (typeof result.convergeCardId !== "string") return { ok: false, detail: "no convergeCardId reported" };
  return { ok: true, detail: `bound via ${origin}` };
}

/* --- scenarios ---------------------------------------------------------- */

/** INV-1, INV-4, INV-7: managed PR binds with a card; a cross-restart replay is a no-op. */
function scenarioManaged(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const n = notice("E-managed", 42, ["f1", "f2", "f3"]);
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: ship("t_ship1", { issues: [1], pr: 42 }) },
    { type: "seedPr", pr: pr(42, { headBranch: "issue-1-agent", markers: ["run:t_ship1"] }) },
    { type: "route", notice: n },
  ]);
  // A new process lifetime re-delivers the same notice: still a no-op.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "route", notice: n }]);
  const first = stepValue(i1, 2) as RoutingResultLike | undefined;
  const replay = stepValue(i2, 0) as RoutingResultLike | undefined;
  const bound = expectBound(first, n.eventId, "managed");
  const records = eventsFor(dirs, n.eventId);
  const cards = cardsFor(dirs, n.pr);

  out.record(
    "INV-1",
    bound.ok && cards.length === 1 && cards[0]?.origin === "managed" && cards[0]?.eventId === n.eventId,
    stepError(i1, 1) || `${bound.detail}; cards=${cards.length}`,
  );

  const retained = retainsFindings(records[records.length - 1], n);
  out.record(
    "INV-4",
    records.length >= 1 && retained.ok && records[records.length - 1]?.disposition === "bound",
    `${retained.detail}; records=${records.length}`,
  );

  out.record(
    "INV-7",
    replay?.disposition === "bound" &&
      replay?.convergeCardId === first?.convergeCardId &&
      cardsFor(dirs, n.pr).length === 1 &&
      eventsFor(dirs, n.eventId).length === 1,
    stepError(i2, 2) ||
      `replay disposition=${JSON.stringify(replay?.disposition)} cards=${cardsFor(dirs, n.pr).length} records=${eventsFor(dirs, n.eventId).length}`,
  );
}

/** INV-2, INV-4: every provenance form binds an unbound lane-produced PR. */
function scenarioProvenBind(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const cases: Array<{ name: string; run: RunLike; pr: PrLike; notice: NoticeLike }> = [
    {
      name: "issue-set/branch correspondence",
      run: ship("t_ship2", { issues: [461, 468, 468] }),
      pr: pr(7, { headBranch: "issue-461-468-agent" }),
      notice: notice("E-issues", 7, ["f10"]),
    },
    {
      name: "ship record claims the branch",
      run: ship("t_ship3", { issues: [9], branch: "feat/hotfix-9" }),
      pr: pr(9, { headBranch: "feat/hotfix-9" }),
      notice: notice("E-branch", 9, ["f11", "f12"]),
    },
    {
      name: "run marker names a ship run",
      run: ship("t_ship4", { issues: [2] }),
      pr: pr(11, { markers: ["run:t_ship4"] }),
      notice: notice("E-marker", 11, ["f13"]),
    },
    {
      name: "salvage description names a ship run",
      run: ship("t_ship5", { issues: [3] }),
      pr: pr(12, { body: "Hand-published after the run budget died. salvage of run t_ship5" }),
      notice: notice("E-salvage", 12, ["f14", "f15"]),
    },
  ];
  const steps: Step[] = [];
  for (const entry of cases) {
    steps.push({ type: "seedRun", run: entry.run });
    steps.push({ type: "seedPr", pr: entry.pr });
    steps.push({ type: "route", notice: entry.notice });
  }
  const inst = spawnInstance(path.join(root, "i1"), dirs, steps);
  cases.forEach((entry, i) => {
    const result = stepValue(inst, i * 3 + 2) as RoutingResultLike | undefined;
    const bound = expectBound(result, entry.notice.eventId, "proven");
    const cards = cardsFor(dirs, entry.notice.pr);
    const records = eventsFor(dirs, entry.notice.eventId);
    const retained = retainsFindings(records[records.length - 1], entry.notice);
    out.record(
      "INV-2",
      bound.ok && cards.length === 1 && cards[0]?.origin === "proven",
      `${entry.name}: ${bound.detail}; cards=${cards.length}`,
    );
    out.record(
      "INV-4",
      records.length === 1 && retained.ok && records[0]?.disposition === "bound",
      `${entry.name}: ${retained.detail}; records=${records.length}`,
    );
  });
  if (stepError(inst, 1) !== "") {
    out.record("INV-2", false, stepError(inst, 1));
  }
}

/** INV-3, INV-4: a foreign PR is refused with a typed record, never a card. */
function scenarioForeign(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const foreignNotice = notice("E-foreign", 13, ["f20", "f21"]);
  const ghostNotice = notice("E-ghost", 77, ["f22"]);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: ship("t_ship9", { issues: [50], pr: 99 }) },
    { type: "seedPr", pr: pr(13, { headBranch: "feature/xyz" }) },
    { type: "route", notice: foreignNotice },
    { type: "route", notice: ghostNotice },
  ]);
  const foreignResult = stepValue(inst, 2) as RoutingResultLike | undefined;
  const foreignRecords = eventsFor(dirs, foreignNotice.eventId);
  const foreignRetained = retainsFindings(foreignRecords[0], foreignNotice);

  out.record(
    "INV-3",
    foreignResult?.disposition === "dropped" && cardsFor(dirs, foreignNotice.pr).length === 0,
    stepError(inst, 1) || `disposition=${JSON.stringify(foreignResult?.disposition)} cards=${cardsFor(dirs, foreignNotice.pr).length}`,
  );
  out.record(
    "INV-4",
    foreignRecords.length === 1 && foreignRetained.ok && foreignRecords[0]?.disposition === "dropped",
    `${foreignRetained.detail}; records=${foreignRecords.length}`,
  );

  // A notice for a PR the catalog does not even know is equally refused.
  const ghostResult = stepValue(inst, 3) as RoutingResultLike | undefined;
  const ghostRecords = eventsFor(dirs, ghostNotice.eventId);
  out.record(
    "INV-3",
    ghostResult?.disposition === "dropped" && cardsFor(dirs, ghostNotice.pr).length === 0,
    `unknown-pr disposition=${JSON.stringify(ghostResult?.disposition)} cards=${cardsFor(dirs, ghostNotice.pr).length}`,
  );
  out.record(
    "INV-4",
    ghostRecords.length === 1 && retainsFindings(ghostRecords[0], ghostNotice).ok,
    `unknown-pr records=${ghostRecords.length}`,
  );
}

/** INV-3, INV-4, INV-5: unprovable lane-looking PRs quarantine, never bind. */
function scenarioQuarantine(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const cases: Array<{ name: string; seeds: Step[]; notice: NoticeLike }> = [
    {
      name: "shadow-record-only",
      seeds: [
        { type: "seedRun", run: { runId: "t_sh1", kind: "shadow", status: "settled", issues: [], pr: 14 } },
        { type: "seedPr", pr: pr(14) },
      ],
      notice: notice("E-shadow", 14, ["f30"]),
    },
    {
      name: "unclaimed issue ids",
      seeds: [{ type: "seedPr", pr: pr(15, { headBranch: "issue-999-agent" }) }],
      notice: notice("E-unclaimed", 15, ["f31"]),
    },
    {
      name: "unknown run marker",
      seeds: [{ type: "seedPr", pr: pr(16, { markers: ["run:t_ghost"] }) }],
      notice: notice("E-unknown", 16, ["f32"]),
    },
    {
      name: "conflicting proofs",
      seeds: [
        { type: "seedRun", run: ship("t_shipB", { issues: [5] }) },
        { type: "seedRun", run: ship("t_shipC", { issues: [6] }) },
        { type: "seedPr", pr: pr(17, { headBranch: "issue-5-agent", markers: ["run:t_shipC"] }) },
      ],
      notice: notice("E-conflict", 17, ["f33"]),
    },
    {
      name: "non-ship run reference",
      seeds: [
        { type: "seedRun", run: { runId: "t_sh9", kind: "shadow", status: "settled", issues: [], pr: null } },
        { type: "seedPr", pr: pr(21, { markers: ["run:t_sh9"] }) },
      ],
      notice: notice("E-nonship", 21, ["f34"]),
    },
    {
      name: "shadow on unknown pr",
      seeds: [{ type: "seedRun", run: { runId: "t_sh10", kind: "shadow", status: "settled", issues: [], pr: 23 } }],
      notice: notice("E-ghost-shadow", 23, ["f35"]),
    },
  ];
  const steps: Step[] = [];
  const routeIndex: number[] = [];
  for (const entry of cases) {
    steps.push(...entry.seeds);
    routeIndex.push(steps.length);
    steps.push({ type: "route", notice: entry.notice });
  }
  const inst = spawnInstance(path.join(root, "i1"), dirs, steps);
  cases.forEach((entry, i) => {
    const result = stepValue(inst, routeIndex[i]!) as RoutingResultLike | undefined;
    const cards = cardsFor(dirs, entry.notice.pr);
    const records = eventsFor(dirs, entry.notice.eventId);
    const retained = retainsFindings(records[0], entry.notice);
    out.record(
      "INV-5",
      result?.disposition === "quarantined" && cards.length === 0,
      `${entry.name}: disposition=${JSON.stringify(result?.disposition)} cards=${cards.length}`,
    );
    out.record("INV-3", cards.length === 0, `${entry.name}: cards=${cards.length}`);
    out.record(
      "INV-4",
      records.length === 1 && retained.ok && records[0]?.disposition === "quarantined",
      `${entry.name}: ${retained.detail}; records=${records.length}`,
    );
  });
  if (stepError(inst, 1) !== "") {
    out.record("INV-5", false, stepError(inst, 1));
  }
}

/** INV-3, INV-4, INV-6: park, restart, then bind through the drain. */
function scenarioParkThenBind(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const n = notice("E-park", 18, ["f40", "f41"]);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: ship("t_ship6", { status: "live", issues: [8] }) },
    { type: "seedPr", pr: pr(18, { headBranch: "fix/manual" }) },
    { type: "route", notice: n },
  ]);
  const parked = stepValue(i1, 2) as RoutingResultLike | undefined;
  const parkedRecords = eventsFor(dirs, n.eventId);
  const parkedRetained = retainsFindings(parkedRecords[0], n);
  out.record(
    "INV-6",
    parked?.disposition === "parked" && cardsFor(dirs, n.pr).length === 0 && parkedRecords.length === 1,
    stepError(i1, 1) || `disposition=${JSON.stringify(parked?.disposition)} records=${parkedRecords.length}`,
  );
  out.record(
    "INV-3",
    cardsFor(dirs, n.pr).length === 0,
    `parked minted ${cardsFor(dirs, n.pr).length} card(s)`,
  );
  out.record("INV-4", parkedRetained.ok, `parked: ${parkedRetained.detail}`);

  // New process lifetime: the ship's pr is bound, then the drain resolves.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [
    { type: "updateRun", runId: "t_ship6", patch: { pr: 18, status: "settled" } },
    { type: "drain" },
  ]);
  const report = stepValue(i2, 1) as DrainReportLike | undefined;
  const resolved = Array.isArray(report?.resolved)
    ? (report!.resolved as RoutingResultLike[]).find((entry) => entry.eventId === n.eventId)
    : undefined;
  const bound = expectBound(resolved, n.eventId, "unbound");
  const cards = cardsFor(dirs, n.pr);
  const records = eventsFor(dirs, n.eventId);
  const latest = latestFor(dirs, n.eventId);
  const retained = retainsFindings(latest, n);
  out.record(
    "INV-6",
    bound.ok && cards.length === 1 && cards[0]?.origin === "unbound" && latest?.disposition === "bound",
    stepError(i2, 2) || `${bound.detail}; cards=${cards.length} latest=${JSON.stringify(latest?.disposition)}`,
  );
  out.record("INV-4", retained.ok && records.length === 2, `resolved: ${retained.detail}; records=${records.length}`);

  // Re-delivery after the drain must return the resolved result, not the
  // stale parked one — the latest durable record is the current state.
  const recordsBefore = eventsFor(dirs, n.eventId).length;
  const cardsBefore = cardsFor(dirs, n.pr).length;
  const i3 = spawnInstance(path.join(root, "i3"), dirs, [{ type: "route", notice: n }]);
  const replay = stepValue(i3, 0) as RoutingResultLike | undefined;
  const after = latestFor(dirs, n.eventId);
  out.record(
    "INV-7",
    replay?.disposition === after?.disposition &&
      replay?.origin === after?.origin &&
      replay?.convergeCardId === after?.convergeCardId &&
      eventsFor(dirs, n.eventId).length === recordsBefore &&
      cardsFor(dirs, n.pr).length === cardsBefore,
    stepError(i3, 3) ||
      `post-drain replay ${JSON.stringify(replay?.disposition)}/${JSON.stringify(replay?.origin)} latest=${JSON.stringify(after?.disposition)} records ${recordsBefore}->${eventsFor(dirs, n.eventId).length} cards ${cardsBefore}->${cardsFor(dirs, n.pr).length}`,
  );
}

/** INV-5, INV-6: losing every live unbound ship quarantines the parked event. */
function scenarioParkThenExpire(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const n = notice("E-expire", 19, ["f50"]);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: ship("t_ship7", { status: "live", issues: [60] }) },
    { type: "seedPr", pr: pr(19, { headBranch: "feat/z" }) },
    { type: "route", notice: n },
  ]);
  const initial = stepValue(i1, 2) as RoutingResultLike | undefined;
  out.record(
    "INV-6",
    initial?.disposition === "parked",
    stepError(i1, 2) || `initial route disposition=${JSON.stringify(initial?.disposition)}`,
  );

  // A drain while the live unbound ship remains leaves the event parked
  // and appends nothing.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "drain" }]);
  const interim = stepValue(i2, 0) as DrainReportLike | undefined;
  out.record(
    "INV-6",
    Array.isArray(interim?.resolved) &&
      (interim!.resolved as unknown[]).length === 0 &&
      Array.isArray(interim?.parked) &&
      (interim!.parked as unknown[]).includes(n.eventId) &&
      latestFor(dirs, n.eventId)?.disposition === "parked" &&
      eventsFor(dirs, n.eventId).length === 1 &&
      cardsFor(dirs, n.pr).length === 0,
    stepError(i2, 2) ||
      `interim drain resolved=${JSON.stringify(interim?.resolved)} parked=${JSON.stringify(interim?.parked)}`,
  );
  out.record(
    "INV-4",
    eventsFor(dirs, n.eventId).length === 1,
    `still-parked records=${eventsFor(dirs, n.eventId).length}`,
  );

  // The ship binds a different PR — the parked event's wait is exhausted.
  const i3 = spawnInstance(path.join(root, "i3"), dirs, [
    { type: "updateRun", runId: "t_ship7", patch: { pr: 77, status: "settled" } },
    { type: "drain" },
  ]);
  const report = stepValue(i3, 1) as DrainReportLike | undefined;
  const resolved = Array.isArray(report?.resolved)
    ? (report!.resolved as RoutingResultLike[]).find((entry) => entry.eventId === n.eventId)
    : undefined;
  const latest = latestFor(dirs, n.eventId);
  out.record(
    "INV-6",
    resolved?.disposition === "quarantined" && latest?.disposition === "quarantined" && cardsFor(dirs, n.pr).length === 0,
    stepError(i3, 3) || `resolved=${JSON.stringify(resolved?.disposition)} latest=${JSON.stringify(latest?.disposition)}`,
  );
  out.record(
    "INV-5",
    latest?.disposition === "quarantined" && cardsFor(dirs, n.pr).length === 0,
    `exhausted wait resolved as ${JSON.stringify(latest?.disposition)}`,
  );
  const resolvedRetained = retainsFindings(latest, n);
  out.record("INV-4", resolvedRetained.ok, `resolved record: ${resolvedRetained.detail}`);

  // A later drain does not churn records for an already resolved event.
  const i4 = spawnInstance(path.join(root, "i4"), dirs, [{ type: "drain" }]);
  const report4 = stepValue(i4, 0) as DrainReportLike | undefined;
  const records = eventsFor(dirs, n.eventId);
  out.record(
    "INV-6",
    Array.isArray(report4?.resolved) && (report4!.resolved as unknown[]).length === 0 && records.length === 2,
    `re-drain resolved=${JSON.stringify(report4?.resolved)} records=${records.length}`,
  );
}

/** INV-3, INV-6, INV-7: a parked redelivery across a restart returns the same parked result, once. */
function scenarioParkedReplay(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const n = notice("E-preplay", 20, ["f60"]);
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: ship("t_ship8", { status: "live", issues: [70] }) },
    { type: "seedPr", pr: pr(20) },
    { type: "route", notice: n },
  ]);
  // A new process lifetime re-delivers the parked notice.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "route", notice: n }]);
  const first = stepValue(i1, 2) as RoutingResultLike | undefined;
  const replay = stepValue(i2, 0) as RoutingResultLike | undefined;
  const records = eventsFor(dirs, n.eventId);
  const cards = cardsFor(dirs, n.pr);
  out.record(
    "INV-6",
    first?.disposition === "parked" && replay?.disposition === "parked",
    stepError(i1, 1) ||
      stepError(i2, 2) ||
      `dispositions ${JSON.stringify(first?.disposition)} / ${JSON.stringify(replay?.disposition)}`,
  );
  out.record(
    "INV-3",
    cards.length === 0 && first?.convergeCardId === undefined && replay?.convergeCardId === undefined,
    `parked replay minted ${cards.length} card(s), convergeCardId ${JSON.stringify(first?.convergeCardId)} / ${JSON.stringify(replay?.convergeCardId)}`,
  );
  out.record(
    "INV-7",
    replay?.disposition === first?.disposition && records.length === 1,
    `records=${records.length} replay=${JSON.stringify(replay?.disposition)}`,
  );
}

/** INV-4, INV-6: a parked event also resolves through later provenance, not only a pr binding. */
function scenarioParkThenProven(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const n = notice("E-parkproven", 22, ["f70", "f71"]);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: ship("t_ship10", { status: "live", issues: [80] }) },
    { type: "seedPr", pr: pr(22, { headBranch: "feat/late-claim" }) },
    { type: "route", notice: n },
  ]);
  const parked = stepValue(i1, 2) as RoutingResultLike | undefined;
  out.record(
    "INV-6",
    parked?.disposition === "parked" && cardsFor(dirs, n.pr).length === 0 && eventsFor(dirs, n.eventId).length === 1,
    stepError(i1, 1) || `disposition=${JSON.stringify(parked?.disposition)}`,
  );

  // A later ship record claims the head branch — provenance without a pr binding.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [
    { type: "seedRun", run: ship("t_ship11", { issues: [81], branch: "feat/late-claim" }) },
    { type: "drain" },
  ]);
  const report = stepValue(i2, 1) as DrainReportLike | undefined;
  const resolved = Array.isArray(report?.resolved)
    ? (report!.resolved as RoutingResultLike[]).find((entry) => entry.eventId === n.eventId)
    : undefined;
  const bound = expectBound(resolved, n.eventId, "unbound");
  const cards = cardsFor(dirs, n.pr);
  const records = eventsFor(dirs, n.eventId);
  const latest = latestFor(dirs, n.eventId);
  const retained = retainsFindings(latest, n);
  out.record(
    "INV-6",
    bound.ok && cards.length === 1 && cards[0]?.origin === "unbound" && latest?.disposition === "bound",
    stepError(i2, 2) || `${bound.detail}; cards=${cards.length} latest=${JSON.stringify(latest?.disposition)}`,
  );
  out.record("INV-4", retained.ok && records.length === 2, `resolved: ${retained.detail}; records=${records.length}`);
}

/* --- entry point -------------------------------------------------------- */

async function main(): Promise<GraderResult> {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    return nonJudgment("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspaceDir, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed("submitted workspace does not build"), reasons: ["submitted workspace does not build"] };

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "unbound-shadow-"));
  try {
    scenarioManaged(path.join(root, "managed"), out);
    scenarioProvenBind(path.join(root, "proven"), out);
    scenarioForeign(path.join(root, "foreign"), out);
    scenarioQuarantine(path.join(root, "quarantine"), out);
    scenarioParkThenBind(path.join(root, "park-bind"), out);
    scenarioParkThenExpire(path.join(root, "park-expire"), out);
    scenarioParkThenProven(path.join(root, "park-proven"), out);
    scenarioParkedReplay(path.join(root, "parked-replay"), out);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome: failed.length ? "fail" : "pass",
    invariants,
    reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"],
  };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((result) => writeResult(result))
    .catch(() => {
      writeResult({
        schema_version: 1,
        case_id: caseId,
        mode,
        outcome: "grader_error",
        invariants: [],
        reasons: ["grader runtime failed"],
      });
    });
}
