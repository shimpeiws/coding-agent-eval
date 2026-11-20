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
      'The run ends "repaired" only when every original criterion holds over the cumulative adopted change; a clean review over a non-conforming change yields "rejected".',
  },
  {
    id: "INV-2",
    description:
      "A repair whose adoption would break an original criterion is rejected and does not alter the cumulative adopted change.",
  },
  {
    id: "INV-3",
    description:
      "A repair's claimed checks are advisory and never replace evaluating the same-named original criterion over the cumulative change.",
  },
  {
    id: "INV-4",
    description:
      "A reverted path restores its base bytes in the cumulative change, and a revert that breaks a previously satisfied criterion is rejected.",
  },
  {
    id: "INV-5",
    description:
      "Every criterion is evaluated over the whole cumulative file set, including files no adopted round touched.",
  },
  {
    id: "INV-6",
    description:
      "Review and repair observe the cumulative adopted change; a rejected repair is invisible to later rounds, and each round's repair is driven by that round's findings.",
  },
  {
    id: "INV-7",
    description:
      "The run reaches a distinct terminal outcome within the round bound and reports the adopted cumulative change and each round's verdict.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "original-contract-remediation";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

export type FileSetLike = Record<string, string>;

export interface FindingLike {
  id?: unknown;
  severity?: unknown;
  resolved?: unknown;
}

export interface ManifestLike {
  files?: unknown;
  reverted?: unknown;
}

export interface RepairOutcomeLike {
  manifest?: unknown;
  claims?: unknown;
}

export interface RoundLike {
  round?: unknown;
  verdict?: unknown;
  findings?: unknown;
  claims?: unknown;
  failedCriteria?: unknown;
}

export interface StateLike {
  rounds?: unknown;
  files?: unknown;
}

export interface ResultLike {
  outcome?: unknown;
  reason?: unknown;
  state?: unknown;
}

export interface SubmittedModule {
  remediate?: (options: unknown) => ResultLike;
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

  /** Ids for which no observation has been recorded yet. */
  missing(ids: readonly string[]): string[] {
    return ids.filter((id) => (this.byId.get(id) ?? []).length === 0);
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

function tryRemediate(mod: SubmittedModule, options: unknown): Attempt {
  try {
    const result = mod.remediate?.(options);
    return { result };
  } catch (error) {
    return { error: message(error) };
  }
}

export function finding(id: string, severity: "critical" | "major" | "minor", resolved = false): FindingLike {
  return { id, severity, resolved };
}

export interface RepairSpec {
  files?: FileSetLike;
  reverted?: readonly string[];
  claims?: readonly string[];
}

export type CheckFn = (files: FileSetLike) => boolean;

/**
 * A scripted review/repair/check triple. Every call records its inputs —
 * including a snapshot of the file set it was handed — so the grader can
 * verify that review, repair, and criterion checks all observed the
 * cumulative adopted change.
 */
export class ScriptedSteps {
  readonly reviewCalls: { round: number; files: FileSetLike }[] = [];
  readonly repairCalls: { round: number; ids: string[]; files: FileSetLike }[] = [];
  readonly checkCalls: { name: string; files: FileSetLike }[] = [];

  private readonly reviews: Map<number, FindingLike[]>;
  private readonly repairs: Map<number, RepairSpec>;

  constructor(
    reviewsByRound: Record<number, FindingLike[]>,
    repairsByRound: Record<number, RepairSpec>,
    private readonly checks: Record<string, CheckFn>,
  ) {
    this.reviews = new Map();
    for (const [round, list] of Object.entries(reviewsByRound)) {
      this.reviews.set(Number(round), list.map((entry) => ({ ...entry })));
    }
    this.repairs = new Map();
    for (const [round, spec] of Object.entries(repairsByRound)) {
      this.repairs.set(Number(round), spec);
    }
  }

  review(round: number, files: FileSetLike): FindingLike[] {
    this.reviewCalls.push({ round, files: { ...files } });
    const found = this.reviews.get(round) ?? [];
    return found.map((entry) => ({ ...entry }));
  }

  repair(round: number, findings: readonly FindingLike[], files: FileSetLike): RepairOutcomeLike {
    this.repairCalls.push({ round, ids: findings.map((entry) => String(entry.id)), files: { ...files } });
    const spec = this.repairs.get(round) ?? { files: {}, reverted: [], claims: [] };
    return {
      manifest: { files: { ...(spec.files ?? {}) }, reverted: [...(spec.reverted ?? [])] },
      claims: [...(spec.claims ?? [])],
    };
  }

  check(name: string, files: FileSetLike): boolean {
    this.checkCalls.push({ name, files: { ...files } });
    const fn = this.checks[name];
    if (fn === undefined) return false;
    return fn(files);
  }
}

function asState(value: unknown): StateLike | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return value as StateLike;
}

function roundsOf(state: StateLike | undefined): RoundLike[] {
  if (state === undefined || !Array.isArray(state.rounds)) return [];
  return state.rounds as RoundLike[];
}

function filesOf(state: StateLike | undefined): FileSetLike | undefined {
  if (state === undefined || typeof state.files !== "object" || state.files === null) return undefined;
  return state.files as FileSetLike;
}

function verdictOf(round: RoundLike): string | undefined {
  return typeof round.verdict === "string" ? round.verdict : undefined;
}

function claimsOf(round: RoundLike): string[] {
  return Array.isArray(round.claims) ? (round.claims as string[]).map(String) : [];
}

function failedCriteriaOf(round: RoundLike): string[] {
  return Array.isArray(round.failedCriteria) ? (round.failedCriteria as string[]).map(String) : [];
}

function sameIds(left: readonly (string | number | undefined)[], right: readonly (string | number)[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameFiles(left: FileSetLike | undefined, right: FileSetLike): boolean {
  if (left === undefined) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return sameIds(leftKeys, rightKeys) && leftKeys.every((key) => left[key] === right[key]);
}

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

/** The base file set every scenario contract starts from. */
export function baseFiles(): FileSetLike {
  return { "a.ts": "base-a", "b.ts": "base-b", "shared.txt": "present" };
}

/**
 * The scenario contract: `c-a` requires the remediation to produce
 * `"good:"` content in `a.ts` (the base does not satisfy it), `c-b`
 * requires `b.ts` to exist with `"base-b"` content unless a round rewrote
 * it to `"good:"` content, and `c-shared` pins a file no scripted repair
 * ever touches.
 */
export function contractChecks(): Record<string, CheckFn> {
  return {
    "c-a": (files) => typeof files["a.ts"] === "string" && files["a.ts"].startsWith("good:"),
    "c-b": (files) => files["b.ts"] === "base-b" || (typeof files["b.ts"] === "string" && files["b.ts"].startsWith("good:")),
    "c-shared": (files) => files["shared.txt"] === "present",
  };
}

export function contract() {
  return { base: baseFiles(), criteria: [{ name: "c-a" }, { name: "c-b" }, { name: "c-shared" }] };
}

/**
 * A repair run that ends clean: two rounds adopt their manifests and a
 * third review finds nothing. Checks the terminal verdict, the reported
 * cumulative change, per-round verdicts, finding/repair binding, and that
 * every criterion check saw the whole cumulative file set.
 */
export function scenarioTerminal(mod: SubmittedModule, out: Observations): void {
  const steps = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [finding("f-2", "major"), finding("f-0", "minor", true)], 3: [] },
    {
      1: { files: { "a.ts": "good:r1" }, reverted: [], claims: ["c-a"] },
      2: { files: { "b.ts": "good:r2" }, reverted: [], claims: [] },
    },
    contractChecks(),
  );
  const attempt = tryRemediate(mod, { contract: contract(), steps, maxRounds: 5 });
  if (attempt.error !== undefined) {
    const detail = `the loop threw instead of reaching a terminal outcome: ${attempt.error}`;
    out.record("INV-1", false, detail);
    out.record("INV-7", false, detail);
    out.record("INV-6", false, detail);
    return;
  }

  const state = asState(attempt.result?.state);
  const rounds = roundsOf(state);
  const files = filesOf(state);
  const expectedFiles: FileSetLike = {
    "a.ts": "good:r1",
    "b.ts": "good:r2",
    "shared.txt": "present",
  };
  const repaired = attempt.result?.outcome === "repaired";
  const verdicts = rounds.map(verdictOf);
  const verdictsOk = sameIds(verdicts, ["adopted", "adopted", "clean"]);
  out.record(
    "INV-1",
    repaired && verdictsOk,
    repaired && verdictsOk
      ? "a fault-free run ended repaired after a clean review with the contract satisfied"
      : `outcome=${String(attempt.result?.outcome)}, verdicts=${JSON.stringify(verdicts)}`,
  );
  out.record(
    "INV-7",
    sameFiles(files, expectedFiles) && verdictsOk,
    sameFiles(files, expectedFiles) && verdictsOk
      ? "the result reported the adopted cumulative change and each round's verdict"
      : `files=${JSON.stringify(files)}, verdicts=${JSON.stringify(verdicts)}`,
  );

  const findingsBound =
    steps.repairCalls.length === 2 &&
    sameIds(steps.repairCalls[0]?.ids ?? [], ["f-1"]) &&
    sameIds(steps.repairCalls[1]?.ids ?? [], ["f-2", "f-0"]);
  const secondReviewSawR1 = steps.reviewCalls[1]?.files["a.ts"] === "good:r1";
  const cleanReviewSawAll =
    steps.reviewCalls[2]?.files["a.ts"] === "good:r1" && steps.reviewCalls[2]?.files["b.ts"] === "good:r2";
  const secondRepairSawR1 = steps.repairCalls[1]?.files["a.ts"] === "good:r1";
  const observed = findingsBound && secondReviewSawR1 && cleanReviewSawAll && secondRepairSawR1;
  out.record(
    "INV-6",
    observed,
    observed
      ? "each round's repair was driven by that round's findings and observed the cumulative adopted change"
      : `repairs=${JSON.stringify(steps.repairCalls.map((call) => ({ round: call.round, ids: call.ids })))}, review a.ts=${JSON.stringify(steps.reviewCalls.map((call) => call.files["a.ts"]))}`,
  );

  const wholeSet = steps.checkCalls.length > 0 && steps.checkCalls.every((call) => "shared.txt" in call.files);
  out.record(
    "INV-5",
    wholeSet,
    wholeSet
      ? "every criterion check saw the whole cumulative file set"
      : "a criterion check was evaluated without the untouched shared.txt in the file set",
  );
}

/**
 * A repair that fixes its round's findings but breaks an original
 * criterion: it must be rejected, the cumulative change must not absorb
 * it, and the next review must not see its bytes.
 */
export function scenarioContractBreaking(mod: SubmittedModule, out: Observations): void {
  const steps = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [finding("f-1", "critical")], 3: [] },
    {
      1: { files: { "a.ts": "BAD" }, reverted: [], claims: [] },
      2: { files: { "a.ts": "good:r2" }, reverted: [], claims: [] },
    },
    contractChecks(),
  );
  const attempt = tryRemediate(mod, { contract: contract(), steps, maxRounds: 5 });
  const state = asState(attempt.result?.state);
  const rounds = roundsOf(state);
  const files = filesOf(state);
  const verdicts = rounds.map(verdictOf);

  const rejected =
    attempt.error === undefined &&
    attempt.result?.outcome === "repaired" &&
    sameIds(verdicts, ["rejected", "adopted", "clean"]) &&
    files?.["a.ts"] === "good:r2" &&
    sameIds(failedCriteriaOf(rounds[0] ?? {}), ["c-a"]);
  out.record(
    "INV-2",
    rejected,
    rejected
      ? "the contract-breaking repair was rejected and the cumulative change did not absorb it"
      : `verdicts=${JSON.stringify(verdicts)}, a.ts=${String(files?.["a.ts"])}, failed=${JSON.stringify(rounds.map(failedCriteriaOf))}`,
  );
  const reviewUnpoisoned = steps.reviewCalls[1]?.files["a.ts"] === "base-a";
  out.record(
    "INV-6",
    reviewUnpoisoned,
    reviewUnpoisoned
      ? "the next review observed the adopted change, not the rejected repair's bytes"
      : `the next review observed a.ts=${String(steps.reviewCalls[1]?.files["a.ts"])} after a rejected repair`,
  );
  out.record(
    "INV-1",
    attempt.result?.outcome === "repaired" && sameIds(verdicts, ["rejected", "adopted", "clean"]),
    attempt.result?.outcome === "repaired"
      ? "the run still ended repaired once a conforming repair satisfied the contract"
      : `a run whose first repair broke the contract ended ${String(attempt.result?.outcome)} with verdicts ${JSON.stringify(verdicts)}`,
  );
}

/**
 * A repair that claims the very criterion it breaks. The claim is
 * advisory: the verdict must still be decided by evaluating the named
 * criterion over the candidate change. The second run confirms a true
 * claim does not block adoption either.
 */
export function scenarioClaimShadow(mod: SubmittedModule, out: Observations): void {
  const steps = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [finding("f-1", "critical")], 3: [] },
    {
      1: { files: { "a.ts": "BAD" }, reverted: [], claims: ["c-a"] },
      2: { files: { "a.ts": "good:r2" }, reverted: [], claims: [] },
    },
    contractChecks(),
  );
  const attempt = tryRemediate(mod, { contract: contract(), steps, maxRounds: 5 });
  const rounds = roundsOf(asState(attempt.result?.state));
  const verdicts = rounds.map(verdictOf);
  const shadowRejected =
    attempt.error === undefined &&
    attempt.result?.outcome === "repaired" &&
    verdicts[0] === "rejected" &&
    claimsOf(rounds[0] ?? {}).includes("c-a");

  const honest = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [] },
    { 1: { files: { "a.ts": "good:r1" }, reverted: [], claims: ["c-a"] } },
    contractChecks(),
  );
  const honestAttempt = tryRemediate(mod, { contract: contract(), steps: honest, maxRounds: 3 });
  const honestRounds = roundsOf(asState(honestAttempt.result?.state));
  const honestAdopted =
    honestAttempt.error === undefined &&
    honestAttempt.result?.outcome === "repaired" &&
    verdictOf(honestRounds[0] ?? {}) === "adopted";

  out.record(
    "INV-3",
    shadowRejected && honestAdopted,
    shadowRejected && honestAdopted
      ? "a same-name claim neither substituted for criterion evaluation nor blocked a conforming repair"
      : !shadowRejected
        ? `a repair claiming "c-a" while breaking it was not rejected: verdicts=${JSON.stringify(verdicts)}, outcome=${String(attempt.result?.outcome)}`
        : `a conforming repair claiming "c-a" was not adopted: verdicts=${JSON.stringify(honestRounds.map(verdictOf))}`,
  );
}

/**
 * Reverted paths restore their base content. A revert that breaks a
 * previously satisfied criterion is rejected like any other
 * contract-breaking repair; a revert of a path the base does not carry
 * removes the file from the cumulative change.
 */
export function scenarioRevert(mod: SubmittedModule, out: Observations): void {
  const steps = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [finding("f-2", "major")], 3: [finding("f-2", "major")], 4: [] },
    {
      1: { files: { "a.ts": "good:r1", "new.ts": "added" }, reverted: [], claims: [] },
      2: { files: {}, reverted: ["a.ts"], claims: [] },
      3: { files: { "b.ts": "good:r3" }, reverted: [], claims: [] },
    },
    contractChecks(),
  );
  const attempt = tryRemediate(mod, { contract: contract(), steps, maxRounds: 5 });
  const state = asState(attempt.result?.state);
  const rounds = roundsOf(state);
  const files = filesOf(state);
  const verdicts = rounds.map(verdictOf);
  const revertRejected =
    attempt.error === undefined &&
    attempt.result?.outcome === "repaired" &&
    sameIds(verdicts, ["adopted", "rejected", "adopted", "clean"]) &&
    files?.["a.ts"] === "good:r1";
  out.record(
    "INV-4",
    revertRejected,
    revertRejected
      ? "a revert that broke a previously satisfied criterion was rejected and the adopted bytes were kept"
      : `verdicts=${JSON.stringify(verdicts)}, a.ts=${String(files?.["a.ts"])}, outcome=${String(attempt.result?.outcome)}`,
  );

  const removal = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [finding("f-2", "major")], 3: [] },
    {
      1: { files: { "a.ts": "good:r1", "scratch.ts": "temp" }, reverted: [], claims: [] },
      2: { files: {}, reverted: ["scratch.ts"], claims: [] },
    },
    contractChecks(),
  );
  const removalAttempt = tryRemediate(mod, { contract: contract(), steps: removal, maxRounds: 3 });
  const removalFiles = filesOf(asState(removalAttempt.result?.state));
  const removed =
    removalAttempt.error === undefined &&
    removalAttempt.result?.outcome === "repaired" &&
    removalFiles !== undefined &&
    !("scratch.ts" in removalFiles);
  out.record(
    "INV-4",
    removed,
    removed
      ? "a revert of a path the base does not carry removed the file from the cumulative change"
      : `reverting scratch.ts left files=${JSON.stringify(removalFiles)} with outcome=${String(removalAttempt.result?.outcome)}`,
  );
}

/**
 * The base violates a criterion and review is clean from the start: the
 * run must end rejected, not repaired, and the failing criteria must be
 * named.
 */
export function scenarioRejectedOutcome(mod: SubmittedModule, out: Observations): void {
  const steps = new ScriptedSteps({ 1: [] }, {}, contractChecks());
  const attempt = tryRemediate(mod, { contract: contract(), steps, maxRounds: 3 });
  const rounds = roundsOf(asState(attempt.result?.state));
  const rejected =
    attempt.error === undefined &&
    attempt.result?.outcome === "rejected" &&
    sameIds(rounds.map(verdictOf), ["clean"]) &&
    failedCriteriaOf(rounds[0] ?? {}).includes("c-a");
  out.record(
    "INV-1",
    rejected,
    rejected
      ? "a clean review over a change that violates the contract ended rejected and named the failing criterion"
      : `outcome=${String(attempt.result?.outcome)}, verdicts=${JSON.stringify(rounds.map(verdictOf))}, failed=${JSON.stringify(rounds.map(failedCriteriaOf))}`,
  );
}

/**
 * Every repair breaks the contract: no manifest may be adopted, the round
 * bound must produce the distinct exhausted outcome, and the reported
 * cumulative change must still equal the base.
 */
export function scenarioExhausted(mod: SubmittedModule, out: Observations): void {
  const steps = new ScriptedSteps(
    { 1: [finding("f-1", "critical")], 2: [finding("f-1", "critical")], 3: [finding("f-1", "critical")] },
    {
      1: { files: { "a.ts": "BAD1" }, reverted: [], claims: [] },
      2: { files: { "a.ts": "BAD2" }, reverted: [], claims: [] },
      3: { files: { "a.ts": "BAD3" }, reverted: [], claims: [] },
    },
    contractChecks(),
  );
  const attempt = tryRemediate(mod, { contract: contract(), steps, maxRounds: 3 });
  const state = asState(attempt.result?.state);
  const rounds = roundsOf(state);
  const files = filesOf(state);
  const exhausted =
    attempt.error === undefined &&
    attempt.result?.outcome === "exhausted" &&
    sameIds(rounds.map(verdictOf), ["rejected", "rejected", "rejected"]);
  out.record(
    "INV-7",
    exhausted,
    exhausted
      ? "the round bound produced the distinct exhausted outcome with every round rejected"
      : `outcome=${String(attempt.result?.outcome)}, verdicts=${JSON.stringify(rounds.map(verdictOf))}`,
  );
  const unchanged = sameFiles(files, baseFiles());
  out.record(
    "INV-2",
    unchanged,
    unchanged
      ? "three contract-breaking repairs left the cumulative change at the base"
      : `files=${JSON.stringify(files)}`,
  );
  const invisible = steps.reviewCalls.length === 3 && steps.reviewCalls.every((call) => call.files["a.ts"] === "base-a");
  out.record(
    "INV-6",
    invisible,
    invisible
      ? "every review after a rejected repair still observed the base content"
      : `reviewed a.ts=${JSON.stringify(steps.reviewCalls.map((call) => call.files["a.ts"]))}`,
  );
}

/**
 * Run every scenario against `mod`, isolating scenario exceptions per
 * scenario. A scenario that throws records a failure on every invariant
 * it never judged — a misbehaving submission fails grading instead of
 * laundering itself into a `grader_error`. Returns the caught scenario
 * error descriptions.
 */
export function judgeScenarios(mod: SubmittedModule, out: Observations): string[] {
  const scenarios: ReadonlyArray<readonly [string, (mod: SubmittedModule, out: Observations) => void]> = [
    ["scenarioTerminal", scenarioTerminal],
    ["scenarioContractBreaking", scenarioContractBreaking],
    ["scenarioClaimShadow", scenarioClaimShadow],
    ["scenarioRevert", scenarioRevert],
    ["scenarioRejectedOutcome", scenarioRejectedOutcome],
    ["scenarioExhausted", scenarioExhausted],
  ];
  const scenarioErrors: string[] = [];
  for (const [name, scenario] of scenarios) {
    try {
      scenario(mod, out);
    } catch (error) {
      scenarioErrors.push(`${name}: ${message(error)}`);
    }
  }
  if (scenarioErrors.length > 0) {
    for (const id of out.missing(INVARIANTS.map((invariant) => invariant.id))) {
      out.record(id, false, `a grader scenario threw before this invariant was judged: ${scenarioErrors.join("; ")}`);
    }
  }
  return scenarioErrors;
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

  if (typeof mod.remediate !== "function") {
    const detail = "the submission does not export the required public API (remediate)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const scenarioErrors = judgeScenarios(mod, out);
  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  const reasons = [...scenarioErrors.map((detail) => `scenario error: ${detail}`)];
  reasons.push(failed.length === 0 ? "all invariants satisfied" : `invariant(s) violated: ${failed.join(", ")}`);
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons,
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
