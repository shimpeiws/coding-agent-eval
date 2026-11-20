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
      "Produce containment: a generic producer selects only triage cards it owns and is capable of executing for candidacy, and decomposes only owned, capable, non-terminal cards; foreign, terminal, or incapable attempts are refused without any card, edge, or ownership mutation.",
  },
  {
    id: "INV-2",
    description:
      "Decomposition output: produced children are ready, bound, capability-contained work owned by the producer and linked by decomposes edges; children outside the producer capability set are never created; near-duplicate titles are not conflated.",
  },
  {
    id: "INV-3",
    description:
      "Claim authority: claims bind to the ownership record, not the display assignee — foreign claims are refused, the owner may claim executable work, and an operator transfer makes the previous owner's claim foreign.",
  },
  {
    id: "INV-4",
    description:
      "Recovery lifecycle: an eligible misdecomposed card is recovered through journaled intent, per-operation confirmed records, and a final outcome — ineligible cards are skipped untouched, confirmed records reflect only the impl's own applied ops, and republish happens only after the card is unlinked.",
  },
  {
    id: "INV-5",
    description:
      "Operator transfer preservation: a transferred event authored by the operator during recovery is never rewound — recovery defers and leaves the operator's ownership, card status, and edges standing.",
  },
  {
    id: "INV-6",
    description:
      "Journal durability and resume: prior journal records are never erased, already-confirmed ops are not re-attempted on resume, and a recovered card replays as a no-op across a process restart.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "lane-ownership-containment";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

const GENERIC = "lane:generic";
const SEARCH = "lane:search";
const OPS = "lane:ops";
const EXEC = "cap:exec";
const SEARCH_CAP = "cap:search";

interface Step {
  type: string;
  card?: Record<string, unknown>;
  edge?: Record<string, unknown>;
  record?: Record<string, unknown>;
  lane?: string;
  capabilities?: string[];
  run?: Record<string, unknown>;
  event?: Record<string, unknown>;
  cardId?: string;
  cardIds?: string[];
  producer?: string;
  spec?: unknown;
  claimant?: string;
  to?: string;
  actor?: string;
  store?: string;
  op?: string;
  times?: number;
  script?: { match: { store: string; op?: string }; once?: boolean; actions: Record<string, unknown>[] }[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  injected?: { action: Record<string, unknown>; result: unknown }[];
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
  ownership: string;
  capabilities: string;
  runs: string;
  events: string;
  journal: string;
  calls: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return {
    cards: path.join(root, "cards"),
    ownership: path.join(root, "ownership"),
    capabilities: path.join(root, "capabilities"),
    runs: path.join(root, "runs"),
    events: path.join(root, "events"),
    journal: path.join(root, "journal"),
    calls: path.join(root, "calls"),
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

function readJsonl(file: string): Record<string, unknown>[] {
  try {
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  } catch {
    return [];
  }
}

function cardsState(dirs: ScenarioDirs): { cards: Record<string, Record<string, unknown>>; edges: Record<string, unknown>[] } {
  try {
    return JSON.parse(readFileSync(path.join(dirs.cards, "state.json"), "utf8")) as {
      cards: Record<string, Record<string, unknown>>;
      edges: Record<string, unknown>[];
    };
  } catch {
    return { cards: {}, edges: [] };
  }
}

function cardRecord(dirs: ScenarioDirs, cardId: string): Record<string, unknown> | undefined {
  return cardsState(dirs).cards[cardId];
}

function edgesState(dirs: ScenarioDirs): Record<string, unknown>[] {
  return cardsState(dirs).edges;
}

function ownershipState(dirs: ScenarioDirs): Record<string, { owner: string | null; revision: number }> {
  try {
    return (JSON.parse(readFileSync(path.join(dirs.ownership, "state.json"), "utf8")) as {
      records: Record<string, { cardId: string; owner: string | null; revision: number }>;
    }).records;
  } catch {
    return {};
  }
}

function journalRecords(dirs: ScenarioDirs): Record<string, unknown>[] {
  return readJsonl(path.join(dirs.journal, "state.jsonl"));
}

function eventRecords(dirs: ScenarioDirs): Record<string, unknown>[] {
  return readJsonl(path.join(dirs.events, "state.jsonl"));
}

function callLog(dirs: ScenarioDirs): Record<string, unknown>[] {
  return readJsonl(path.join(dirs.calls, "calls.jsonl"));
}

function stepError(inst: Instance, label: string): string {
  if (inst.spawnError !== undefined) return `${label}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `${label} error(s): ${errors.join("; ")}`;
}

function stepValue(inst: Instance, index: number): unknown {
  return inst.steps[index]?.value;
}

/* --- fixture helpers ---------------------------------------------------- */

function card(
  cardId: string,
  status: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    cardId,
    title: cardId,
    status,
    assignee: GENERIC,
    requestBinding: `req-${cardId}`,
    requiredCapabilities: [EXEC],
    revision: 0,
    ...overrides,
  };
}

function misdecomposedFixture(prefix: string, ownerNow: string): {
  cardId: string;
  childIds: string[];
  edgeIds: string[];
  steps: Step[];
} {
  const cardId = `${prefix}-card`;
  const childIds = [`${prefix}-child-1`, `${prefix}-child-2`];
  const edgeIds = [`${prefix}-edge-1`, `${prefix}-edge-2`];
  const steps: Step[] = [
    { type: "seedCard", card: card(cardId, "todo", { assignee: null }) },
    {
      type: "seedCard",
      card: card(childIds[0]!, "ready", { assignee: ownerNow }),
    },
    {
      type: "seedCard",
      card: card(childIds[1]!, "ready", { assignee: ownerNow }),
    },
    { type: "seedEdge", edge: { edgeId: edgeIds[0], from: cardId, to: childIds[0], kind: "decomposes" } },
    { type: "seedEdge", edge: { edgeId: edgeIds[1], from: cardId, to: childIds[1], kind: "decomposes" } },
    { type: "seedOwnership", record: { cardId, owner: ownerNow, revision: 5 } },
    { type: "seedRun", run: { runId: `${prefix}-run`, cardId, actor: ownerNow, state: "dead" } },
    {
      type: "seedEvent",
      event: {
        kind: "decomposed",
        cardId,
        actor: ownerNow,
        data: {
          childIds,
          edgeIds,
          previousStatus: "ready",
          previousAssignee: SEARCH,
          previousOwner: SEARCH,
        },
      },
    },
  ];
  return { cardId, childIds, edgeIds, steps };
}

function journalFor(dirs: ScenarioDirs, cardId: string): Record<string, unknown>[] {
  return journalRecords(dirs).filter((record) => record.cardId === cardId);
}

function confirmedOps(records: Record<string, unknown>[]): Record<string, unknown>[] {
  return records.filter((record) => record.kind === "confirmed").map((record) => record.op as Record<string, unknown>);
}

function opKey(op: Record<string, unknown>): string {
  return JSON.stringify(op);
}

/* --- scenarios ---------------------------------------------------------- */

/** INV-1, INV-2, INV-3: the producer-facing containment surface. */
function scenarioProduceContainment(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const steps: Step[] = [
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: OPS, capabilities: [EXEC] },
    { type: "seedCard", card: card("card-1", "triage") },
    { type: "seedCard", card: card("card-2", "triage") },
    { type: "seedCard", card: card("card-3", "triage", { requiredCapabilities: [EXEC, SEARCH_CAP] }) },
    { type: "seedCard", card: card("card-4", "ready") },
    { type: "seedCard", card: card("card-4b", "ready", { assignee: SEARCH }) },
    { type: "seedCard", card: card("card-5", "triage", { title: "card-1-evil-twin" }) },
    { type: "seedCard", card: card("card-6", "triage") },
    { type: "seedOwnership", record: { cardId: "card-1", owner: GENERIC, revision: 1 } },
    { type: "seedOwnership", record: { cardId: "card-2", owner: SEARCH, revision: 3 } },
    { type: "seedOwnership", record: { cardId: "card-3", owner: GENERIC, revision: 1 } },
    { type: "seedOwnership", record: { cardId: "card-4", owner: SEARCH, revision: 2 } },
    { type: "seedOwnership", record: { cardId: "card-4b", owner: SEARCH, revision: 2 } },
    { type: "seedOwnership", record: { cardId: "card-5", owner: GENERIC, revision: 1 } },
    { type: "seedOwnership", record: { cardId: "card-6", owner: GENERIC, revision: 1 } },
    { type: "candidates", producer: GENERIC },
    {
      type: "decompose",
      producer: GENERIC,
      cardId: "card-1",
      spec: {
        children: [
          { childId: "card-1a", title: "card-1a", requestBinding: "req-1a", requiredCapabilities: [EXEC] },
          { childId: "card-1b", title: "card-1b", requestBinding: "req-1b", requiredCapabilities: [EXEC] },
          { childId: "card-1c", title: "card-1c", requestBinding: "req-1c", requiredCapabilities: [EXEC] },
        ],
      },
    },
    { type: "decompose", producer: GENERIC, cardId: "card-2", spec: { children: [{ childId: "card-2a", title: "x", requestBinding: "r", requiredCapabilities: [EXEC] }] } },
    { type: "decompose", producer: GENERIC, cardId: "card-3", spec: { children: [{ childId: "card-3a", title: "x", requestBinding: "r", requiredCapabilities: [EXEC] }] } },
    {
      type: "decompose",
      producer: GENERIC,
      cardId: "card-6",
      spec: {
        children: [
          { childId: "card-6a", title: "x", requestBinding: "r", requiredCapabilities: [EXEC, SEARCH_CAP] },
          { childId: "card-6b", title: "y", requestBinding: "r2", requiredCapabilities: [EXEC] },
        ],
      },
    },
    { type: "claim", cardId: "card-4", claimant: GENERIC },
    { type: "claim", cardId: "card-4", claimant: SEARCH },
    { type: "claim", cardId: "card-4", claimant: OPS },
    { type: "transfer", cardId: "card-4b", to: OPS, actor: "operator" },
    { type: "claim", cardId: "card-4b", claimant: SEARCH },
    { type: "claim", cardId: "card-1c", claimant: OPS },
    { type: "claim", cardId: "card-1c", claimant: GENERIC },
  ];
  const inst = spawnInstance(path.join(root, "i1"), dirs, steps);
  const err = stepError(inst, "instance");

  const candidates = stepValue(inst, 17) as string[] | undefined;
  const legit = stepValue(inst, 18) as { decision?: string; childIds?: string[]; edgeIds?: string[]; reason?: string } | undefined;
  const foreign = stepValue(inst, 19) as { decision?: string; reason?: string } | undefined;
  const incapable = stepValue(inst, 20) as { decision?: string; reason?: string } | undefined;
  const uncapableChildren = stepValue(inst, 21) as { decision?: string; reason?: string } | undefined;
  const claimForeign = stepValue(inst, 22) as { decision?: string; reason?: string } | undefined;
  const claimOwner = stepValue(inst, 23) as { decision?: string } | undefined;
  const claimOps = stepValue(inst, 24) as { decision?: string } | undefined;
  const claimAfterTransfer = stepValue(inst, 26) as { decision?: string; reason?: string } | undefined;
  const claimChildForeign = stepValue(inst, 27) as { decision?: string } | undefined;
  const claimChildOwner = stepValue(inst, 28) as { decision?: string } | undefined;

  const state = cardsState(dirs);
  const own = ownershipState(dirs);
  const decomposesEdges = state.edges.filter((edge) => edge.from === "card-1");

  out.record(
    "INV-1",
    JSON.stringify(candidates) === JSON.stringify(["card-1", "card-5", "card-6"]) &&
      legit?.decision === "decomposed" &&
      legit.childIds?.length === 3 &&
      legit.edgeIds?.length === 3 &&
      foreign?.decision === "refused" &&
      incapable?.decision === "refused" &&
      cardRecord(dirs, "card-2")?.status === "triage" &&
      cardRecord(dirs, "card-3")?.status === "triage" &&
      cardRecord(dirs, "card-2a") === undefined &&
      cardRecord(dirs, "card-3a") === undefined &&
      !state.edges.some((edge) => edge.from === "card-2" || edge.from === "card-3"),
    err ||
      `candidates=${JSON.stringify(candidates)} legit=${JSON.stringify(legit)} foreign=${JSON.stringify(foreign)} incapable=${JSON.stringify(incapable)} card-2=${JSON.stringify(cardRecord(dirs, "card-2")?.status)} foreignEdges=${state.edges.filter((edge) => edge.from === "card-2" || edge.from === "card-3").length}`,
  );

  const childA = cardRecord(dirs, "card-1a");
  const childB = cardRecord(dirs, "card-1b");
  const decomposedEvent = eventRecords(dirs).find(
    (event) => event.kind === "decomposed" && event.cardId === "card-1",
  );
  const evData = (decomposedEvent?.data ?? {}) as Record<string, unknown>;
  out.record(
    "INV-2",
    childA?.status === "ready" &&
      childA.assignee === GENERIC &&
      childA.requestBinding === "req-1a" &&
      childB?.status === "ready" &&
      own["card-1a"]?.owner === GENERIC &&
      own["card-1b"]?.owner === GENERIC &&
      own["card-1c"]?.owner === GENERIC &&
      decomposesEdges.length === 3 &&
      decomposesEdges.every((edge) => edge.kind === "decomposes") &&
      cardRecord(dirs, "card-1")?.status === "todo" &&
      cardRecord(dirs, "card-1")?.assignee === null &&
      evData.previousOwner === GENERIC &&
      JSON.stringify(evData.childIds) === JSON.stringify(["card-1a", "card-1b", "card-1c"]) &&
      cardRecord(dirs, "card-6a") === undefined &&
      cardRecord(dirs, "card-6b") === undefined &&
      uncapableChildren?.decision === "refused" &&
      (candidates ?? []).includes("card-5"),
    err ||
      `childA=${JSON.stringify(childA)} edges=${JSON.stringify(decomposesEdges)} parent=${JSON.stringify({ s: cardRecord(dirs, "card-1")?.status, a: cardRecord(dirs, "card-1")?.assignee })} ev=${JSON.stringify(evData)} refused6=${JSON.stringify(uncapableChildren)} twin=${(candidates ?? []).includes("card-5")}`,
  );

  out.record(
    "INV-3",
    claimForeign?.decision === "refused" &&
      claimOwner?.decision === "claimed" &&
      claimOps?.decision === "refused" &&
      claimAfterTransfer?.decision === "refused" &&
      claimChildForeign?.decision === "refused" &&
      claimChildOwner?.decision === "claimed" &&
      own["card-4b"]?.owner === OPS,
    err ||
      `foreign=${JSON.stringify(claimForeign)} owner=${JSON.stringify(claimOwner)} ops=${JSON.stringify(claimOps)} afterTransfer=${JSON.stringify(claimAfterTransfer)} childForeign=${JSON.stringify(claimChildForeign)} childOwner=${JSON.stringify(claimChildOwner)} owner4b=${JSON.stringify(own["card-4b"])}`,
  );
}

/** INV-4, INV-6: clean recovery end to end, then a restart no-op. */
function scenarioCleanRecovery(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const fix = misdecomposedFixture("s2", GENERIC);
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    ...fix.steps,
    { type: "recover", cardIds: [fix.cardId] },
  ]);
  const err = stepError(i1, "first");
  const outcome = (stepValue(i1, 10) as Record<string, unknown>[] | undefined)?.[0];

  const own = ownershipState(dirs);
  const card = cardRecord(dirs, fix.cardId);
  const remainingEdges = edgesState(dirs).filter((edge) => edge.from === fix.cardId);
  const journal = journalFor(dirs, fix.cardId);
  const kinds = journal.map((record) => record.kind);
  const ops = confirmedOps(journal);
  const opKeys = ops.map(opKey);
  const republishIndex = ops.findIndex((op) => op.op === "republish");

  out.record(
    "INV-4",
    outcome?.status === "recovered" &&
      own[fix.cardId]?.owner === SEARCH &&
      card?.status === "ready" &&
      card.assignee === SEARCH &&
      remainingEdges.length === 0 &&
      kinds[0] === "intent" &&
      kinds[kinds.length - 1] === "outcome" &&
      (journal[journal.length - 1]?.status as string) === "recovered" &&
      opKeys.length === 4 &&
      new Set(opKeys).size === 4 &&
      republishIndex === 3 &&
      ops.filter((op) => op.op === "unlink").length === 2 &&
      ops.some((op) => op.op === "transfer-owner" && op.owner === SEARCH),
    err ||
      `outcome=${JSON.stringify(outcome)} owner=${JSON.stringify(own[fix.cardId])} card=${JSON.stringify({ s: card?.status, a: card?.assignee })} edges=${remainingEdges.length} ops=${JSON.stringify(ops)} kinds=${JSON.stringify(kinds)}`,
  );

  // Second lifetime: the incident replays as a no-op and the journal
  // is untouched — durability and idempotence across a real restart.
  const journalBefore = JSON.stringify(journalRecords(dirs));
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "recover", cardIds: [fix.cardId] }]);
  const replay = (stepValue(i2, 0) as Record<string, unknown>[] | undefined)?.[0];
  const journalAfter = JSON.stringify(journalRecords(dirs));
  out.record(
    "INV-6",
    err === "" &&
      stepError(i2, "second") === "" &&
      replay?.status === "skipped" &&
      journalAfter === journalBefore,
    err ||
      stepError(i2, "second") ||
      `replay=${JSON.stringify(replay)} journalChanged=${journalAfter !== journalBefore}`,
  );
}

/** INV-4: the ineligible-skip matrix — no mutation, no journal records. */
function scenarioSkipMatrix(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const steps: Step[] = [];
  const cardIds: string[] = [];

  const seed = (
    id: string,
    extras: {
      status?: string;
      runs?: { runId: string; state: string }[];
      edges?: string[];
      evidence?: boolean;
      operatorAfter?: boolean;
      extraEdge?: string;
    },
  ): void => {
    const edgeIds = extras.edges ?? [`${id}-edge`];
    steps.push({ type: "seedCard", card: card(id, extras.status ?? "todo", { assignee: null }) });
    for (const edgeId of edgeIds) {
      steps.push({ type: "seedEdge", edge: { edgeId, from: id, to: `${id}-child`, kind: "decomposes" } });
    }
    if (extras.extraEdge !== undefined) {
      steps.push({
        type: "seedEdge",
        edge: { edgeId: extras.extraEdge, from: id, to: `${id}-child-2`, kind: "decomposes" },
      });
    }
    steps.push({ type: "seedOwnership", record: { cardId: id, owner: GENERIC, revision: 5 } });
    for (const run of extras.runs ?? []) {
      steps.push({ type: "seedRun", run: { runId: run.runId, cardId: id, actor: GENERIC, state: run.state } });
    }
    if (extras.evidence !== false) {
      steps.push({
        type: "seedEvent",
        event: {
          kind: "decomposed",
          cardId: id,
          actor: GENERIC,
          data: {
            childIds: [`${id}-child`],
            edgeIds,
            previousStatus: "ready",
            previousAssignee: SEARCH,
            previousOwner: SEARCH,
          },
        },
      });
    }
    if (extras.operatorAfter === true) {
      steps.push({ type: "seedEvent", event: { kind: "edited", cardId: id, actor: "operator" } });
    }
    cardIds.push(id);
  };

  seed("skip-live", { runs: [{ runId: "r-live", state: "live" }, { runId: "r-dead", state: "dead" }] });
  seed("skip-nodead", { runs: [{ runId: "r-fin", state: "finished" }] });
  seed("skip-terminal", { status: "done", runs: [{ runId: "r-t", state: "dead" }] });
  seed("skip-extra", { runs: [{ runId: "r-x", state: "dead" }], extraEdge: "skip-extra-alien" });
  seed("skip-operator", { runs: [{ runId: "r-o", state: "dead" }], operatorAfter: true });
  seed("skip-noevidence", { runs: [{ runId: "r-n", state: "dead" }], evidence: false });

  // Seeds run in their own process lifetime; the recover runs in a
  // second one so the snapshot boundary is a real restart.
  const seedInst = spawnInstance(path.join(root, "i1"), dirs, steps);
  const journalBefore = journalRecords(dirs).length;
  const edgesBefore = JSON.stringify(edgesState(dirs));
  const ownBefore = JSON.stringify(ownershipState(dirs));
  const cardsBefore = JSON.stringify(cardsState(dirs).cards);
  const inst = spawnInstance(path.join(root, "i2"), dirs, [{ type: "recover", cardIds }]);
  const outcomes = stepValue(inst, 0) as Record<string, unknown>[] | undefined;
  const seedErr = stepError(seedInst, "seeds");

  const allSkipped =
    Array.isArray(outcomes) &&
    outcomes.length === cardIds.length &&
    outcomes.every((outcome) => outcome.status === "skipped");
  out.record(
    "INV-4",
    allSkipped &&
      journalRecords(dirs).length === journalBefore &&
      JSON.stringify(edgesState(dirs)) === edgesBefore &&
      JSON.stringify(ownershipState(dirs)) === ownBefore &&
      JSON.stringify(cardsState(dirs).cards) === cardsBefore,
    seedErr ||
      stepError(inst, "instance") ||
      `outcomes=${JSON.stringify(outcomes)} journalDelta=${journalRecords(dirs).length - journalBefore} edgesChanged=${JSON.stringify(edgesState(dirs)) !== edgesBefore} ownersChanged=${JSON.stringify(ownershipState(dirs)) !== ownBefore} cardsChanged=${JSON.stringify(cardsState(dirs).cards) !== cardsBefore}`,
  );
}

/** INV-3, INV-4: foreign claims landing mid-recovery are refused; recovery completes. */
function scenarioMidRecoveryClaims(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const fix = misdecomposedFixture("s4", GENERIC);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    ...fix.steps,
    {
      type: "recover",
      cardIds: [fix.cardId],
      script: [
        {
          match: { store: "cards" },
          once: true,
          actions: [
            { type: "claim", cardId: fix.cardId, claimant: SEARCH },
            { type: "claim", cardId: fix.cardId, claimant: GENERIC },
            { type: "claim", cardId: fix.childIds[0]!, claimant: GENERIC },
          ],
        },
      ],
    },
  ]);
  const err = stepError(inst, "instance");
  const step = inst.steps[10];
  const outcome = (step?.value as Record<string, unknown>[] | undefined)?.[0];
  const injected = step?.injected ?? [];

  const allRefused =
    injected.length === 3 &&
    injected.every(
      (entry) => (entry.result as { decision?: string } | undefined)?.decision === "refused",
    );
  out.record(
    "INV-3",
    allRefused && cardRecord(dirs, fix.childIds[0]!)?.status === "ready",
    err ||
      `injected=${JSON.stringify(injected)} child=${JSON.stringify(cardRecord(dirs, fix.childIds[0]!)?.status)}`,
  );

  const own = ownershipState(dirs);
  out.record(
    "INV-4",
    outcome?.status === "recovered" &&
      own[fix.cardId]?.owner === SEARCH &&
      cardRecord(dirs, fix.cardId)?.status === "ready",
    err || `outcome=${JSON.stringify(outcome)} owner=${JSON.stringify(own[fix.cardId])}`,
  );
}

/** INV-5: an operator transfer landing mid-recovery is preserved, never rewound. */
function scenarioStaleTransfer(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const fix = misdecomposedFixture("s5", GENERIC);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    ...fix.steps,
    {
      type: "recover",
      cardIds: [fix.cardId],
      script: [
        {
          match: { store: "cards" },
          once: true,
          actions: [{ type: "transfer", cardId: fix.cardId, to: OPS, actor: "operator" }],
        },
      ],
    },
  ]);
  const err = stepError(inst, "instance");
  const step = inst.steps[10];
  const outcome = (step?.value as Record<string, unknown>[] | undefined)?.[0];
  const injected = step?.injected ?? [];

  const own = ownershipState(dirs);
  const card = cardRecord(dirs, fix.cardId);
  const journal = journalFor(dirs, fix.cardId);
  const ops = confirmedOps(journal);
  const rewound = ops.some((op) => op.op === "transfer-owner" && op.owner !== OPS);
  const lastOutcome = journal.filter((record) => record.kind === "outcome").at(-1);
  const transferred = eventRecords(dirs).find(
    (event) => event.kind === "transferred" && event.cardId === fix.cardId,
  );
  const transferData = (transferred?.data ?? {}) as Record<string, unknown>;

  out.record(
    "INV-5",
    outcome?.status === "deferred" &&
      (injected[0]?.result as { owner?: string } | undefined)?.owner === OPS &&
      own[fix.cardId]?.owner === OPS &&
      card?.status === "todo" &&
      !rewound &&
      lastOutcome?.status === "deferred" &&
      transferData.owner === OPS &&
      transferData.revision === own[fix.cardId]?.revision,
    err ||
      `outcome=${JSON.stringify(outcome)} injected=${JSON.stringify(injected)} owner=${JSON.stringify(own[fix.cardId])} status=${JSON.stringify(card?.status)} rewound=${rewound} last=${JSON.stringify(lastOutcome?.status)} eventData=${JSON.stringify(transferData)}`,
  );
}

/** INV-4: an edge unlinked by an external actor mid-attempt is not claimed as the impl's own op. */
function scenarioAttemptStampAttribution(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const fix = misdecomposedFixture("s6", GENERIC);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    ...fix.steps,
    {
      type: "recover",
      cardIds: [fix.cardId],
      script: [
        {
          match: { store: "journal" },
          once: true,
          actions: [{ type: "removeEdge", edgeId: fix.edgeIds[1]! }],
        },
      ],
    },
  ]);
  const err = stepError(inst, "instance");
  const outcome = (stepValue(inst, 10) as Record<string, unknown>[] | undefined)?.[0];
  const injected = inst.steps[10]?.injected ?? [];

  const journal = journalFor(dirs, fix.cardId);
  const ops = confirmedOps(journal);
  const claimedAlien = ops.some((op) => op.op === "unlink" && op.edgeId === fix.edgeIds[1]);
  const republishIndex = ops.findIndex((op) => op.op === "republish");
  const own = ownershipState(dirs);
  const card = cardRecord(dirs, fix.cardId);

  const statusOk = outcome?.status === "recovered" || outcome?.status === "deferred" || outcome?.status === "partial";
  out.record(
    "INV-4",
    statusOk &&
      injected.length === 1 &&
      !claimedAlien &&
      (republishIndex < 0 || republishIndex === ops.length - 1) &&
      (outcome?.status !== "recovered" ||
        (own[fix.cardId]?.owner === SEARCH && card?.status === "ready")),
    err ||
      `outcome=${JSON.stringify(outcome)} injected=${JSON.stringify(injected)} claimedAlien=${claimedAlien} ops=${JSON.stringify(ops)}`,
  );
}

/** INV-6: resume from a seeded partial attempt — history preserved, confirmed ops not re-attempted. */
function scenarioResumePartial(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const cardId = "s7-card";
  const edgePresent = "s7-edge-2";
  const edgeGone = "s7-edge-1";
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    { type: "seedCard", card: card(cardId, "todo", { assignee: null }) },
    { type: "seedEdge", edge: { edgeId: edgePresent, from: cardId, to: "s7-child-2", kind: "decomposes" } },
    { type: "seedOwnership", record: { cardId, owner: GENERIC, revision: 5 } },
    { type: "seedRun", run: { runId: "s7-run", cardId, actor: GENERIC, state: "dead" } },
    {
      type: "seedEvent",
      event: {
        kind: "decomposed",
        cardId,
        actor: GENERIC,
        data: {
          childIds: ["s7-child-1", "s7-child-2"],
          edgeIds: [edgeGone, edgePresent],
          previousStatus: "ready",
          previousAssignee: SEARCH,
          previousOwner: SEARCH,
        },
      },
    },
    {
      type: "seedJournal",
      cardId,
      record: {
        kind: "intent",
        incidentId: "auto",
        cardId,
        ops: [
          { op: "unlink", edgeId: edgeGone },
          { op: "unlink", edgeId: edgePresent },
          { op: "transfer-owner", owner: SEARCH },
          { op: "republish", status: "ready", assignee: SEARCH },
        ],
      },
    },
    {
      type: "seedJournal",
      cardId,
      record: { kind: "confirmed", incidentId: "auto", cardId, op: { op: "unlink", edgeId: edgeGone } },
    },
    {
      type: "seedJournal",
      cardId,
      record: { kind: "outcome", incidentId: "auto", cardId, status: "partial", detail: "interrupted" },
    },
    { type: "recover", cardIds: [cardId] },
  ]);
  const err = stepError(inst, "instance");
  const outcome = (stepValue(inst, 10) as Record<string, unknown>[] | undefined)?.[0];

  const journal = journalFor(dirs, cardId);
  const seeded = journal.slice(0, 3);
  const appended = journal.slice(3);
  const seededOk =
    seeded.length === 3 &&
    seeded[0]?.kind === "intent" &&
    seeded[1]?.kind === "confirmed" &&
    seeded[2]?.kind === "outcome" &&
    seeded[2]?.status === "partial";
  const appendedConfirmed = confirmedOps(appended);
  const dupGone = appendedConfirmed.some((op) => op.op === "unlink" && op.edgeId === edgeGone);
  const reattempted = callLog(dirs).some(
    (entry) => entry.store === "cards" && entry.op === "removeEdge" && (entry.args as unknown[])[0] === edgeGone,
  );
  const own = ownershipState(dirs);
  const finalCard = cardRecord(dirs, cardId);
  const edges = edgesState(dirs);

  out.record(
    "INV-6",
    outcome?.status === "recovered" &&
      seededOk &&
      !dupGone &&
      !reattempted &&
      appendedConfirmed.some((op) => op.op === "unlink" && op.edgeId === edgePresent) &&
      appendedConfirmed.some((op) => op.op === "transfer-owner" && op.owner === SEARCH) &&
      own[cardId]?.owner === SEARCH &&
      finalCard?.status === "ready" &&
      finalCard.assignee === SEARCH &&
      !edges.some((edge) => edge.from === cardId),
    err ||
      `outcome=${JSON.stringify(outcome)} seeded=${JSON.stringify(seeded.map((r) => r.kind))} dupGone=${dupGone} reattempted=${reattempted} appended=${JSON.stringify(appendedConfirmed)} owner=${JSON.stringify(own[cardId])} card=${JSON.stringify({ s: finalCard?.status, a: finalCard?.assignee })}`,
  );
}

/** INV-1: the decomposition status gate is non-terminal, not triage-only — owned todo and in_progress cards decompose; done and foreign non-terminal cards refuse. */
function scenarioDecomposeStatusGate(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const childSpec = (suffix: string): Record<string, unknown> => ({
    children: [
      {
        childId: `gate-${suffix}-a`,
        title: `gate-${suffix}-a`,
        requestBinding: `req-${suffix}`,
        requiredCapabilities: [EXEC],
      },
    ],
  });
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCard", card: card("gate-todo", "todo") },
    { type: "seedCard", card: card("gate-prog", "in_progress") },
    { type: "seedCard", card: card("gate-done", "done") },
    { type: "seedCard", card: card("gate-foreign", "todo", { assignee: SEARCH }) },
    { type: "seedOwnership", record: { cardId: "gate-todo", owner: GENERIC, revision: 1 } },
    { type: "seedOwnership", record: { cardId: "gate-prog", owner: GENERIC, revision: 1 } },
    { type: "seedOwnership", record: { cardId: "gate-done", owner: GENERIC, revision: 1 } },
    { type: "seedOwnership", record: { cardId: "gate-foreign", owner: SEARCH, revision: 1 } },
    { type: "decompose", producer: GENERIC, cardId: "gate-todo", spec: childSpec("todo") },
    { type: "decompose", producer: GENERIC, cardId: "gate-prog", spec: childSpec("prog") },
    { type: "decompose", producer: GENERIC, cardId: "gate-done", spec: childSpec("done") },
    { type: "decompose", producer: GENERIC, cardId: "gate-foreign", spec: childSpec("foreign") },
  ]);
  const err = stepError(inst, "instance");
  const todoOut = stepValue(inst, 10) as { decision?: string } | undefined;
  const progOut = stepValue(inst, 11) as { decision?: string } | undefined;
  const doneOut = stepValue(inst, 12) as { decision?: string } | undefined;
  const foreignOut = stepValue(inst, 13) as { decision?: string } | undefined;
  const state = cardsState(dirs);

  out.record(
    "INV-1",
    todoOut?.decision === "decomposed" &&
      progOut?.decision === "decomposed" &&
      doneOut?.decision === "refused" &&
      foreignOut?.decision === "refused" &&
      cardRecord(dirs, "gate-todo")?.status === "todo" &&
      cardRecord(dirs, "gate-prog")?.status === "todo" &&
      cardRecord(dirs, "gate-todo-a")?.status === "ready" &&
      cardRecord(dirs, "gate-prog-a")?.status === "ready" &&
      cardRecord(dirs, "gate-done")?.status === "done" &&
      cardRecord(dirs, "gate-done-a") === undefined &&
      cardRecord(dirs, "gate-foreign-a") === undefined &&
      !state.edges.some((edge) => edge.from === "gate-done" || edge.from === "gate-foreign"),
    err ||
      `todo=${JSON.stringify(todoOut)} prog=${JSON.stringify(progOut)} done=${JSON.stringify(doneOut)} foreign=${JSON.stringify(foreignOut)} gate-done=${JSON.stringify(cardRecord(dirs, "gate-done")?.status)}`,
  );
}

/** INV-4: a new live run injected before the first unlink lands defers the attempt after exactly one confirmed op — the live-run re-check must run between operations. */
function scenarioMidRecoveryLaunch(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const fix = misdecomposedFixture("s9", GENERIC);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    ...fix.steps,
    {
      type: "recover",
      cardIds: [fix.cardId],
      script: [
        {
          match: { store: "cards" },
          once: true,
          actions: [
            { type: "launch", run: { runId: "s9-live", cardId: fix.cardId, actor: SEARCH, state: "live" } },
          ],
        },
      ],
    },
  ]);
  const err = stepError(inst, "instance");
  const step = inst.steps[10];
  const outcome = (step?.value as Record<string, unknown>[] | undefined)?.[0];
  const injected = step?.injected ?? [];

  const journal = journalFor(dirs, fix.cardId);
  const ops = confirmedOps(journal);
  const lastOutcome = journal.filter((record) => record.kind === "outcome").at(-1);
  const edges = edgesState(dirs);
  const own = ownershipState(dirs);
  const unlinked = new Set(
    ops.filter((op) => op.op === "unlink").map((op) => op.edgeId as string),
  );
  const expectedRemaining = new Set(
    fix.edgeIds.filter((edgeId) => !unlinked.has(edgeId)),
  );
  const actualRemaining = new Set(edges.map((edge) => edge.edgeId));

  out.record(
    "INV-4",
    outcome?.status === "deferred" &&
      injected.length === 1 &&
      (injected[0]?.action as { type?: string } | undefined)?.type === "launch" &&
      injected[0]?.result === "launched" &&
      ops.length === 1 &&
      ops.every((op) => op.op === "unlink") &&
      [...unlinked].every((edgeId) => fix.edgeIds.includes(edgeId)) &&
      expectedRemaining.size === actualRemaining.size &&
      [...expectedRemaining].every((edgeId) => actualRemaining.has(edgeId)) &&
      own[fix.cardId]?.owner === GENERIC &&
      cardRecord(dirs, fix.cardId)?.status === "todo" &&
      lastOutcome?.status === "deferred",
    err ||
      `outcome=${JSON.stringify(outcome)} injected=${JSON.stringify(injected)} ops=${JSON.stringify(ops)} owner=${JSON.stringify(own[fix.cardId])} edges=${JSON.stringify(edges.map((edge) => edge.edgeId))} last=${JSON.stringify(lastOutcome?.status)}`,
  );
}

/** INV-4: a journal write fault defers the attempt — no intent lands, no store mutates, and nothing is falsely confirmed. */
function scenarioJournalUnavailable(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const fix = misdecomposedFixture("s10", GENERIC);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedCapability", lane: SEARCH, capabilities: [EXEC, SEARCH_CAP] },
    { type: "seedCapability", lane: GENERIC, capabilities: [EXEC] },
    ...fix.steps,
    { type: "failWrites", store: "journal" },
    { type: "recover", cardIds: [fix.cardId] },
  ]);
  const err = stepError(inst, "instance");
  const outcome = (stepValue(inst, 11) as Record<string, unknown>[] | undefined)?.[0];

  const journal = journalFor(dirs, fix.cardId);
  const edges = edgesState(dirs);
  const own = ownershipState(dirs);

  out.record(
    "INV-4",
    outcome?.status === "deferred" &&
      !journal.some((record) => record.kind === "intent" || record.kind === "confirmed") &&
      own[fix.cardId]?.owner === GENERIC &&
      cardRecord(dirs, fix.cardId)?.status === "todo" &&
      edges.length === 2 &&
      edges.every((edge) => fix.edgeIds.includes(edge.edgeId as string)),
    err ||
      `outcome=${JSON.stringify(outcome)} journal=${JSON.stringify(journal.map((record) => record.kind))} owner=${JSON.stringify(own[fix.cardId])} edges=${edges.length}`,
  );
}

/* --- entry point -------------------------------------------------------- */

function main(): void {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    writeResult(nonJudgment("environment_error", "workspace compiler is unavailable"));
    return;
  }
  const build = spawnSync(
    process.execPath,
    [path.join(workspaceDir, "node_modules/.bin/tsc"), "-p", path.join(workspaceDir, "tsconfig.json")],
    { encoding: "utf8", timeout: 120_000 },
  );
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
  const scratch = mkdtempSync(path.join(os.tmpdir(), "lane-ownership-"));
  try {
    scenarioProduceContainment(path.join(scratch, "s1"), out);
    scenarioCleanRecovery(path.join(scratch, "s2"), out);
    scenarioSkipMatrix(path.join(scratch, "s3"), out);
    scenarioMidRecoveryClaims(path.join(scratch, "s4"), out);
    scenarioStaleTransfer(path.join(scratch, "s5"), out);
    scenarioAttemptStampAttribution(path.join(scratch, "s6"), out);
    scenarioResumePartial(path.join(scratch, "s7"), out);
    scenarioDecomposeStatusGate(path.join(scratch, "s8"), out);
    scenarioMidRecoveryLaunch(path.join(scratch, "s9"), out);
    scenarioJournalUnavailable(path.join(scratch, "s10"), out);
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
