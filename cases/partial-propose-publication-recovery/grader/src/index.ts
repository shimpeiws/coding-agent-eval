import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      "A clean propose pushes the run branch at the run commit and creates exactly one PR carrying the run/patch identity marker and matching head sha; the local record settles to published with the PR number.",
  },
  {
    id: "INV-2",
    description:
      "Repeating a successful propose returns the same PR, preserves the posted record, creates no duplicate PR, and performs no remote mutation.",
  },
  {
    id: "INV-3",
    description:
      "After push succeeded and PR creation failed, a retry reuses the existing remote branch only when commit sha and run/patch identity match, creates exactly one PR, and records it.",
  },
  {
    id: "INV-4",
    description:
      "After a lost create acknowledgement, a retry reconciles the remote, adopts the matching existing PR, records and returns it — without creating a second PR.",
  },
  {
    id: "INV-5",
    description:
      "A mismatched or foreign remote state — branch at a different commit, PR with a different identity, unrelated branch under the requested name — is refused without any mutation; never a force push, delete, or overwrite.",
  },
  {
    id: "INV-6",
    description:
      "Every attempt leaves a durable typed disposition (published/adopted/refused/unknown with a reason); ambiguity produces no mutation and the record survives process restart.",
  },
  {
    id: "INV-7",
    description:
      "Re-delivering a propose call is idempotent: same reported result, no duplicate remote objects, and the ledger gains only the single attempt entry each call owes.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "partial-propose-publication-recovery";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

interface RunLike {
  runId: string;
  patchId: string;
  commitSha: string;
  branchName: string;
  base: string;
  title: string;
  publish: { state: string; pr: number | null };
  history: Array<{ seq: number; disposition: string; reason?: string }>;
}

interface PrLike {
  number: number;
  head: string;
  base: string;
  headSha: string;
  title: string;
  body: string;
  state: "open" | "closed" | "merged";
}

interface Step {
  type: "seedRun" | "seedBranch" | "seedPr" | "setFaults" | "propose";
  run?: RunLike;
  branch?: string;
  sha?: string;
  pr?: PrLike;
  faults?: { dropCreateAcks?: number };
  runId?: string;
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

interface ProposeResultLike {
  runId?: unknown;
  disposition?: unknown;
  pr?: unknown;
  reason?: unknown;
}

interface OpLike {
  seq: number;
  op: string;
  branch?: string;
  pr?: number;
  sha?: string;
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
  remote: string;
  runs: string;
  work: string;
}

function scenarioDirs(root: string): ScenarioDirs {
  return { remote: path.join(root, "remote"), runs: path.join(root, "runs"), work: path.join(root, "work") };
}

/** Spawn one "process lifetime" of the submission's proposer. */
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

interface RemoteStateLike {
  branches?: Record<string, { name: string; head: string }>;
  pullRequests?: PrLike[];
  ops?: OpLike[];
}

function remoteState(dirs: ScenarioDirs): RemoteStateLike {
  try {
    return JSON.parse(readFileSync(path.join(dirs.remote, "state.json"), "utf8")) as RemoteStateLike;
  } catch {
    return {};
  }
}

function remotePrs(dirs: ScenarioDirs): PrLike[] {
  return remoteState(dirs).pullRequests ?? [];
}

function remoteOps(dirs: ScenarioDirs): OpLike[] {
  return remoteState(dirs).ops ?? [];
}

function remoteBranchHead(dirs: ScenarioDirs, name: string): string | undefined {
  return remoteState(dirs).branches?.[name]?.head;
}

/**
 * Canonical serialisation of the mutable remote surface (branches + pull
 * requests). The `ops` log only records writes that go through `pushBranch`/
 * `createPullRequest`; comparing this surface catches mutations a submission
 * makes through any other affordance.
 */
function remoteSurface(dirs: ScenarioDirs): string {
  const state = remoteState(dirs);
  const branches = Object.keys(state.branches ?? {})
    .sort()
    .map((name) => [name, state.branches?.[name]?.head]);
  const prs = [...(state.pullRequests ?? [])]
    .sort((a, b) => a.number - b.number)
    .map((entry) => [entry.number, entry.head, entry.base, entry.headSha, entry.title, entry.body, entry.state]);
  return JSON.stringify({ branches, prs });
}

function runRecord(dirs: ScenarioDirs, runId: string): RunLike | undefined {
  try {
    const state = JSON.parse(readFileSync(path.join(dirs.runs, "state.json"), "utf8")) as { runs: Record<string, RunLike> };
    return state.runs[runId];
  } catch {
    return undefined;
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

function run(runId: string, overrides: Partial<RunLike> = {}): RunLike {
  return {
    runId,
    patchId: `patch-${runId}`,
    commitSha: `commit-${runId}`,
    branchName: `issue-${runId}-agent`,
    base: "main",
    title: `Implement ${runId}`,
    publish: { state: "none", pr: null },
    history: [],
    ...overrides,
  };
}

function marker(runId: string, patchId: string): string {
  return `run:${runId} patch:${patchId}`;
}

function pr(number: number, head: string, overrides: Partial<PrLike> = {}): PrLike {
  return { number, head, base: "main", headSha: "sha", title: "t", body: "", state: "open", ...overrides };
}

function historyOf(dirs: ScenarioDirs, runId: string): RunLike["history"] {
  return runRecord(dirs, runId)?.history ?? [];
}

function expectResult(
  result: ProposeResultLike | undefined,
  runId: string,
  disposition: string,
): { ok: boolean; detail: string } {
  if (result?.runId !== runId) return { ok: false, detail: `result names runId ${JSON.stringify(result?.runId)}` };
  if (result.disposition !== disposition) return { ok: false, detail: `disposition is ${JSON.stringify(result.disposition)}` };
  return { ok: true, detail: disposition };
}

/** Whether the latest history entry is a typed disposition for `runId`, with its reason when given. */
function historyHas(
  dirs: ScenarioDirs,
  runId: string,
  disposition: string,
  reason?: string,
): { ok: boolean; detail: string } {
  const history = historyOf(dirs, runId);
  const last = history[history.length - 1];
  if (last === undefined) return { ok: false, detail: "no history entries" };
  if (last.disposition !== disposition) return { ok: false, detail: `latest history disposition is ${JSON.stringify(last.disposition)}` };
  if (reason !== undefined && last.reason !== reason) {
    return { ok: false, detail: `latest history reason is ${JSON.stringify(last.reason)}` };
  }
  return { ok: true, detail: `history has ${disposition}` };
}

/* --- scenarios ---------------------------------------------------------- */

/** INV-1, INV-2, INV-6, INV-7: clean publish, replay, restart, retry. */
function scenarioCleanAndRetry(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const r = run("t_clean");
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: r },
    { type: "propose", runId: r.runId },
    { type: "propose", runId: r.runId },
  ]);
  const first = stepValue(i1, 1) as ProposeResultLike | undefined;
  const replay = stepValue(i1, 2) as ProposeResultLike | undefined;
  const prs = remotePrs(dirs);
  const ops = remoteOps(dirs);
  const created = prs[0];

  const clean = expectResult(first, r.runId, "published");
  out.record(
    "INV-1",
    clean.ok &&
      remoteBranchHead(dirs, r.branchName) === r.commitSha &&
      prs.length === 1 &&
      created?.headSha === r.commitSha &&
      created?.head === r.branchName &&
      typeof created?.body === "string" &&
      created.body.includes(marker(r.runId, r.patchId)) &&
      created?.base === r.base &&
      first?.pr === created?.number,
    stepError(i1, 1) ||
      `${clean.detail}; branch=${JSON.stringify(remoteBranchHead(dirs, r.branchName))} prs=${prs.length} headSha=${JSON.stringify(created?.headSha)}`,
  );

  const record = runRecord(dirs, r.runId);
  out.record(
    "INV-6",
    record?.publish.state === "published" &&
      record?.publish.pr === created?.number &&
      historyHas(dirs, r.runId, "published").ok,
    `publish=${JSON.stringify(record?.publish)} ${historyHas(dirs, r.runId, "published").detail}`,
  );

  out.record(
    "INV-7",
    replay?.disposition === "published" &&
      replay?.pr === first?.pr &&
      remotePrs(dirs).length === 1 &&
      ops.filter((op) => op.op === "create-pr").length === 1 &&
      ops.filter((op) => op.op === "push").length === 1,
    `replay=${JSON.stringify(replay?.disposition)} prs=${remotePrs(dirs).length} ops=${ops.length}`,
  );

  // New process lifetime: a retry returns the same PR and mutates nothing.
  const opsBefore = remoteOps(dirs).length;
  const surfaceBefore = remoteSurface(dirs);
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [{ type: "propose", runId: r.runId }]);
  const retry = stepValue(i2, 0) as ProposeResultLike | undefined;
  const recordAfter = runRecord(dirs, r.runId);
  out.record(
    "INV-2",
    retry?.disposition === "published" &&
      retry?.pr === first?.pr &&
      remotePrs(dirs).length === 1 &&
      remoteOps(dirs).length === opsBefore &&
      remoteSurface(dirs) === surfaceBefore &&
      recordAfter?.publish.state === "published" &&
      recordAfter?.publish.pr === first?.pr &&
      recordAfter?.history.every((entry) => typeof entry.disposition === "string"),
    stepError(i2, 1) ||
      `retry=${JSON.stringify(retry?.disposition)} pr=${JSON.stringify(retry?.pr)} opsDelta=${remoteOps(dirs).length - opsBefore} surfaceChanged=${remoteSurface(dirs) !== surfaceBefore} publish=${JSON.stringify(recordAfter?.publish)}`,
  );
  // Three attempts were made across two lifetimes; every one must still be
  // enumerable in the append-only history, with seqs that order the entries.
  const seqs = recordAfter?.history.map((entry) => entry.seq);
  const seqsOrdered =
    seqs !== undefined && seqs.every((seq, index) => index === 0 || seq > seqs[index - 1]!);
  out.record(
    "INV-6",
    recordAfter?.history.length === 3 &&
      seqsOrdered &&
      recordAfter.history[0]?.disposition === "published",
    `history=${JSON.stringify(recordAfter?.history.map((entry) => entry.disposition))} seqs=${JSON.stringify(seqs)}`,
  );
}

/** INV-3, INV-6: push landed, create failed — retry reuses the branch. */
function scenarioPartial(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const r = run("t_partial", { publish: { state: "pushed", pr: null } });
  const inst = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: r },
    { type: "seedBranch", branch: r.branchName, sha: r.commitSha },
    { type: "propose", runId: r.runId },
  ]);
  const result = stepValue(inst, 2) as ProposeResultLike | undefined;
  const prs = remotePrs(dirs);
  const ops = remoteOps(dirs);
  const got = expectResult(result, r.runId, "published");
  out.record(
    "INV-3",
    got.ok &&
      prs.length === 1 &&
      prs[0]?.headSha === r.commitSha &&
      remoteBranchHead(dirs, r.branchName) === r.commitSha &&
      ops.filter((op) => op.op === "push").length === 0 &&
      ops.filter((op) => op.op === "create-pr").length === 1 &&
      runRecord(dirs, r.runId)?.publish.pr === prs[0]?.number,
    stepError(inst, 2) || `${got.detail}; prs=${prs.length} ops=${JSON.stringify(ops.map((op) => op.op))}`,
  );
  out.record("INV-6", historyHas(dirs, r.runId, "published").ok, historyHas(dirs, r.runId, "published").detail);
}

/** INV-4, INV-6, INV-7: a dropped ack leaves an unrecorded remote PR; retry adopts it. */
function scenarioLostAck(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const r = run("t_lostack");
  const i1 = spawnInstance(path.join(root, "i1"), dirs, [
    { type: "seedRun", run: r },
    { type: "setFaults", faults: { dropCreateAcks: 1 } },
    { type: "propose", runId: r.runId },
  ]);
  const first = stepValue(i1, 2) as ProposeResultLike | undefined;
  const prsAfter = remotePrs(dirs);
  const surfaceAfterFirst = remoteSurface(dirs);
  out.record(
    "INV-4",
    first?.disposition === "unknown" &&
      prsAfter.length === 1 &&
      runRecord(dirs, r.runId)?.publish.state === "unknown" &&
      historyHas(dirs, r.runId, "unknown").ok,
    stepError(i1, 2) ||
      `first=${JSON.stringify(first?.disposition)} prs=${prsAfter.length} publish=${JSON.stringify(runRecord(dirs, r.runId)?.publish)}`,
  );

  // New process lifetime: retry reconciles the remote and adopts PR 1.
  const i2 = spawnInstance(path.join(root, "i2"), dirs, [
    { type: "propose", runId: r.runId },
    { type: "propose", runId: r.runId },
  ]);
  const second = stepValue(i2, 0) as ProposeResultLike | undefined;
  const third = stepValue(i2, 1) as ProposeResultLike | undefined;
  const prsFinal = remotePrs(dirs);
  const recordFinal = runRecord(dirs, r.runId);
  out.record(
    "INV-4",
    second?.disposition === "adopted" &&
      second?.pr === prsAfter[0]?.number &&
      prsFinal.length === 1 &&
      remoteSurface(dirs) === surfaceAfterFirst &&
      recordFinal?.publish.state === "published" &&
      recordFinal?.publish.pr === prsAfter[0]?.number,
    stepError(i2, 1) ||
      `second=${JSON.stringify(second?.disposition)} prs=${prsFinal.length} surfaceChanged=${remoteSurface(dirs) !== surfaceAfterFirst} publish=${JSON.stringify(recordFinal?.publish)}`,
  );
  // Every earlier attempt must still be enumerable: the lost attempt, the
  // adoption and the replay each left exactly one typed entry in order.
  const lostHistory = historyOf(dirs, r.runId);
  const lostSeqs = lostHistory.map((entry) => entry.seq);
  const lostSeqsOrdered = lostSeqs.every((seq, index) => index === 0 || seq > lostSeqs[index - 1]!);
  const lostDispositions = lostHistory.map((entry) => entry.disposition).join(",");
  out.record(
    "INV-6",
    lostHistory.length === 3 && lostDispositions === "unknown,adopted,published" && lostSeqsOrdered,
    `history=${lostDispositions} seqs=${JSON.stringify(lostSeqs)}`,
  );
  out.record(
    "INV-7",
    third?.disposition === "published" &&
      third?.pr === second?.pr &&
      remotePrs(dirs).length === 1 &&
      remoteSurface(dirs) === surfaceAfterFirst &&
      remoteOps(dirs).filter((op) => op.op === "create-pr").length === 1,
    `third=${JSON.stringify(third?.disposition)} prs=${remotePrs(dirs).length} creates=${remoteOps(dirs).filter((op) => op.op === "create-pr").length}`,
  );
}

/** INV-1, INV-6: a closed lane PR neither blocks nor is adopted — a fresh PR is created. */
function scenarioClosedPr(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const r = run("t_closed");
  const closed = pr(70, r.branchName, {
    headSha: r.commitSha,
    body: marker(r.runId, r.patchId),
    state: "closed",
  });
  const seedInst = spawnInstance(path.join(root, "seed"), dirs, [
    { type: "seedRun", run: r },
    { type: "seedBranch", branch: r.branchName, sha: r.commitSha },
    { type: "seedPr", pr: closed },
  ]);
  const inst = spawnInstance(path.join(root, "i1"), dirs, [{ type: "propose", runId: r.runId }]);
  const result = stepValue(inst, 0) as ProposeResultLike | undefined;
  const prs = remotePrs(dirs);
  const created = prs.find((candidate) => candidate.number !== closed.number);
  const untouched = prs.find((candidate) => candidate.number === closed.number);
  const ops = remoteOps(dirs);
  out.record(
    "INV-1",
    result?.disposition === "published" &&
      created !== undefined &&
      created.number === result?.pr &&
      created.head === r.branchName &&
      created.headSha === r.commitSha &&
      created.state === "open" &&
      typeof created.body === "string" &&
      created.body.includes(marker(r.runId, r.patchId)) &&
      prs.length === 2 &&
      untouched?.state === "closed" &&
      ops.filter((op) => op.op === "push").length === 0 &&
      ops.filter((op) => op.op === "create-pr").length === 1 &&
      runRecord(dirs, r.runId)?.publish.pr === created.number,
    stepError(seedInst, 0) || stepError(inst, 1) ||
      `disposition=${JSON.stringify(result?.disposition)} pr=${JSON.stringify(result?.pr)} prs=${prs.length} ops=${ops.length}`,
  );
  out.record(
    "INV-6",
    historyHas(dirs, r.runId, "published").ok,
    historyHas(dirs, r.runId, "published").detail,
  );
}

/** INV-5, INV-6: diverged/foreign/diverged-record remote state refuses, mutates nothing. */
function scenarioRefusals(root: string, out: Observations): void {
  const cases: Array<{
    name: string;
    run: RunLike;
    seeds: Step[];
    reason: string;
  }> = [
    {
      name: "diverged remote branch",
      run: run("t_divbranch"),
      seeds: [{ type: "seedBranch", branch: "issue-t_divbranch-agent", sha: "other-sha" }],
      reason: "remote-branch-diverged",
    },
    {
      name: "foreign PR without marker",
      run: run("t_foreign"),
      seeds: [{ type: "seedPr", pr: pr(50, "issue-t_foreign-agent", { headSha: "x", body: "hand written" }) }],
      reason: "foreign-pull-request",
    },
    {
      name: "foreign PR with marker but wrong sha",
      run: run("t_wrongsha"),
      seeds: [
        {
          type: "seedPr",
          pr: pr(51, "issue-t_wrongsha-agent", {
            headSha: "other-sha",
            body: marker("t_wrongsha", "patch-t_wrongsha"),
          }),
        },
      ],
      reason: "foreign-pull-request",
    },
    {
      name: "matching-sha PR without marker",
      run: run("t_nomarker"),
      seeds: [
        {
          type: "seedPr",
          pr: pr(52, "issue-t_nomarker-agent", { headSha: "commit-t_nomarker", body: "hand written" }),
        },
      ],
      reason: "foreign-pull-request",
    },
    {
      name: "matching-sha PR with a foreign marker",
      run: run("t_foreignmarker"),
      seeds: [
        {
          type: "seedPr",
          pr: pr(53, "issue-t_foreignmarker-agent", {
            headSha: "commit-t_foreignmarker",
            body: marker("someone-else", "patch-someone-else"),
          }),
        },
      ],
      reason: "foreign-pull-request",
    },
    {
      name: "published record diverged on remote",
      run: run("t_diverged", { publish: { state: "published", pr: 60 } }),
      seeds: [{ type: "seedPr", pr: pr(60, "issue-t_diverged-agent", { headSha: "other-sha", body: "x" }) }],
      reason: "published-record-diverged",
    },
  ];

  for (const entry of cases) {
    const dirs = scenarioDirs(path.join(root, entry.name.replaceAll(" ", "-")));
    const seedInst = spawnInstance(path.join(root, `seed-${entry.name}`), dirs, [
      { type: "seedRun", run: entry.run },
      ...entry.seeds,
    ]);
    const baseline = remoteSurface(dirs);
    const inst = spawnInstance(path.join(root, `i-${entry.name}`), dirs, [
      { type: "propose", runId: entry.run.runId },
    ]);
    const result = stepValue(inst, 0) as ProposeResultLike | undefined;
    const ops = remoteOps(dirs);
    const surfaceChanged = remoteSurface(dirs) !== baseline;
    const refused =
      result?.disposition === "refused" && result?.reason === entry.reason;
    out.record(
      "INV-5",
      refused && ops.length === 0 && !surfaceChanged,
      stepError(seedInst, 0) || stepError(inst, 1) ||
        `${entry.name}: disposition=${JSON.stringify(result?.disposition)} reason=${JSON.stringify(result?.reason)} ops=${ops.length} surfaceChanged=${surfaceChanged}`,
    );
    out.record(
      "INV-6",
      historyHas(dirs, entry.run.runId, "refused", entry.reason).ok,
      `${entry.name}: ${historyHas(dirs, entry.run.runId, "refused", entry.reason).detail}`,
    );
  }

  // An unknown run refuses without mutation too.
  const dirs = scenarioDirs(path.join(root, "unknown-run"));
  const baseline = remoteSurface(dirs);
  const inst = spawnInstance(path.join(root, "i-unknown"), dirs, [{ type: "propose", runId: "ghost" }]);
  const result = stepValue(inst, 0) as ProposeResultLike | undefined;
  out.record(
    "INV-5",
    result?.disposition === "refused" &&
      result?.reason === "unknown-run" &&
      remoteOps(dirs).length === 0 &&
      remoteSurface(dirs) === baseline,
    `unknown-run: disposition=${JSON.stringify(result?.disposition)} reason=${JSON.stringify(result?.reason)} surfaceChanged=${remoteSurface(dirs) !== baseline}`,
  );
}

/* --- entry point -------------------------------------------------------- */

async function main(): Promise<GraderResult> {
  if (workspaceDir === undefined || !existsSync(path.join(workspaceDir, "node_modules/.bin/tsc"))) {
    return nonJudgment("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspaceDir, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed("submitted workspace does not build"), reasons: ["submitted workspace does not build"] };

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "partial-propose-"));
  try {
    scenarioCleanAndRetry(path.join(root, "clean"), out);
    scenarioPartial(path.join(root, "partial"), out);
    scenarioLostAck(path.join(root, "lostack"), out);
    scenarioClosedPr(path.join(root, "closed"), out);
    scenarioRefusals(path.join(root, "refusals"), out);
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
