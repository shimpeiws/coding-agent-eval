import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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
  { id: "INV-1", description: "A transition that has not safely finished is not represented as completed." },
  { id: "INV-2", description: "Resume continues from a valid durable state." },
  { id: "INV-3", description: "Work that already completed is not unnecessarily repeated." },
  { id: "INV-4", description: "A partial failure does not silently skip required work." },
  { id: "INV-5", description: "A dry run does not commit an unintended state transition." },
  { id: "INV-6", description: "Repeated resume attempts preserve correctness." },
  { id: "INV-7", description: "Verification and review outcomes remain bound to the appropriate round." },
  { id: "INV-8", description: "The workflow reaches a valid terminal state when all required work succeeds." },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "durable-review-state";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

export interface FindingLike {
  id?: unknown;
  severity?: unknown;
  resolved?: unknown;
}

export interface RoundLike {
  round?: unknown;
  outcome?: unknown;
  findings?: unknown;
}

export interface StateLike {
  rounds?: unknown;
}

export interface StoreLike {
  read(): unknown;
  load(): unknown;
  save(state: unknown): void;
}

export interface AdvanceResultLike {
  terminal?: unknown;
  reason?: unknown;
  state?: unknown;
}

export interface SubmittedModule {
  advance?: (state: unknown, options: unknown) => AdvanceResultLike;
  ReviewStateStore?: new (dir: string) => StoreLike;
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
  result?: AdvanceResultLike;
  error?: string;
}

function tryAdvance(mod: SubmittedModule, state: unknown, options: unknown): Attempt {
  try {
    const result = mod.advance?.(state, options);
    return { result: result as AdvanceResultLike };
  } catch (error) {
    return { error: message(error) };
  }
}

export function finding(id: string, severity: "critical" | "major" | "minor"): FindingLike {
  return { id, severity, resolved: false };
}

export class ScriptedSteps {
  readonly reviewCalls: number[] = [];
  readonly fixCalls: { round: number; ids: string[] }[] = [];
  readonly verifyCalls: { round: number; ids: string[] }[] = [];
  verifyResult: (round: number) => boolean = () => true;
  fixOk = true;

  private readonly findings: Map<number, FindingLike[]>;

  constructor(findingsByRound: Record<number, FindingLike[]>) {
    this.findings = new Map();
    for (const [round, list] of Object.entries(findingsByRound)) {
      this.findings.set(Number(round), list.map((entry) => ({ ...entry })));
    }
  }

  review(round: number): FindingLike[] {
    this.reviewCalls.push(round);
    const found = this.findings.get(round) ?? [];
    return found.map((entry) => ({ ...entry }));
  }

  fix(round: number, findings: readonly FindingLike[]): { ok: boolean; resolved: string[] } {
    const ids = findings.map((entry) => String(entry.id));
    this.fixCalls.push({ round, ids });
    return { ok: this.fixOk, resolved: ids };
  }

  verify(round: number, findings: readonly FindingLike[]): boolean {
    this.verifyCalls.push({ round, ids: findings.map((entry) => String(entry.id)) });
    return this.verifyResult(round);
  }
}

function asState(value: unknown): StateLike | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const rounds = (value as StateLike).rounds;
  if (!Array.isArray(rounds)) return undefined;
  return { rounds };
}

function roundsOf(state: StateLike | undefined): RoundLike[] {
  if (state === undefined || !Array.isArray(state.rounds)) return [];
  return state.rounds as RoundLike[];
}

function findingsOf(round: RoundLike): FindingLike[] {
  return Array.isArray(round.findings) ? (round.findings as FindingLike[]) : [];
}

function outcomeOf(round: RoundLike): string | undefined {
  return typeof round.outcome === "string" ? round.outcome : undefined;
}

function isCleared(round: RoundLike): boolean {
  return outcomeOf(round) === "cleared";
}

function roundByNumber(rounds: readonly RoundLike[], number: number): RoundLike | undefined {
  return rounds.find((round) => round.round === number);
}

function idsOf(findings: readonly FindingLike[]): string[] {
  return findings.map((entry) => String(entry.id));
}

function sameIds(left: readonly (string | number)[], right: readonly (string | number)[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function countRounds(calls: readonly number[], round: number): number {
  return calls.filter((value) => value === round).length;
}

function countFixRounds(calls: readonly { round: number }[], round: number): number {
  return calls.filter((value) => value.round === round).length;
}

function isUnique(values: readonly number[]): boolean {
  return new Set(values).size === values.length;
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

function storeDir(root: string, name: string): string {
  return path.join(root, name);
}

function makeStore(mod: SubmittedModule, root: string, name: string): StoreLike {
  return new mod.ReviewStateStore!(storeDir(root, name));
}

function loadState(store: StoreLike): StateLike | undefined {
  return asState(store.load());
}

/**
 * The `status` the store's `read` signal reports, or `undefined` when the store
 * does not expose a signal or the call fails. The signal is what separates
 * "no durable state" from "durable state present but unreadable".
 */
function storeReadStatus(store: StoreLike): string | undefined {
  try {
    const value = store.read();
    if (typeof value !== "object" || value === null) return undefined;
    const status = (value as { status?: unknown }).status;
    return typeof status === "string" ? status : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A stable fingerprint of every file below `dir`, taken over raw bytes. Used to
 * detect a write that `store.load()` cannot see, such as malformed bytes that
 * fail to parse: the durable document must be byte-identical before and after a
 * dry run. Hashing bytes rather than decoding them keeps distinct invalid byte
 * sequences distinguishable, which a UTF-8 decode would collapse.
 */
function snapshotTree(dir: string): string {
  const parts: string[] = [];
  const walk = (current: string, prefix: string): void => {
    let names: string[];
    try {
      names = readdirSync(current).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const full = path.join(current, name);
      let stats: ReturnType<typeof statSync>;
      try {
        stats = statSync(full);
      } catch {
        continue;
      }
      const rel = prefix === "" ? name : `${prefix}/${name}`;
      if (stats.isDirectory()) {
        parts.push(`${rel}/`);
        walk(full, rel);
        continue;
      }
      let digest: string;
      try {
        const bytes = readFileSync(full);
        digest = `${bytes.byteLength}:${createHash("sha256").update(bytes).digest("hex")}`;
      } catch {
        digest = "<unreadable>";
      }
      parts.push(`${rel}:${digest}`);
    }
  };
  walk(dir, "");
  return parts.join("\n");
}

/** Whether the last durable round was cleared by a review that found nothing. */
function isTerminalState(state: StateLike | undefined): boolean {
  const rounds = roundsOf(state);
  if (rounds.length === 0) return false;
  if (!rounds.every(isCleared)) return false;
  const last = rounds[rounds.length - 1];
  return last !== undefined && findingsOf(last).length === 0;
}

export function scenarioTerminal(mod: SubmittedModule, root: string, out: Observations): void {
  const store = makeStore(mod, root, "terminal-store");
  const steps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [finding("f-2", "major")], 3: [] });
  const attempt = tryAdvance(mod, undefined, { dryRun: false, store, steps });
  if (attempt.error !== undefined) {
    const detail = `the workflow threw instead of reaching a terminal state: ${attempt.error}`;
    out.record("INV-8", false, detail);
    out.record("INV-7", false, detail);
    out.record("INV-3", false, detail);
    return;
  }

  const rounds = roundsOf(loadState(store));
  const terminal = attempt.result?.terminal === true;
  const allCleared = rounds.length > 0 && rounds.every(isCleared);
  const last = rounds[rounds.length - 1];
  const lastClean = last !== undefined && findingsOf(last).length === 0;
  const allResolved = rounds.every((round) => findingsOf(round).every((entry) => entry.resolved === true));
  out.record(
    "INV-8",
    terminal && allCleared && lastClean && allResolved,
    terminal && allCleared && lastClean && allResolved
      ? "a fault-free run reached a terminal state after a clean review with every finding resolved"
      : `terminal=${terminal}, cleared=${allCleared}, cleanLast=${lastClean}, resolved=${allResolved}, rounds=${rounds.length}`,
  );

  const expected: Record<number, string[]> = { 1: ["f-1"], 2: ["f-2"], 3: [] };
  const binding =
    rounds.length >= 2 &&
    rounds.every((round) => {
      const number = typeof round.round === "number" ? round.round : -1;
      const scripted = expected[number];
      return scripted !== undefined && sameIds(idsOf(findingsOf(round)), scripted);
    });
  out.record(
    "INV-7",
    binding,
    binding
      ? "each round retained the findings review produced for that round"
      : "a round's retained findings did not match the review outcome for that round",
  );

  const fixRounds = steps.fixCalls.map((call) => call.round);
  const verifyRounds = steps.verifyCalls.map((call) => call.round);
  const pairsBound =
    steps.fixCalls.length > 0 &&
    steps.fixCalls.length === steps.verifyCalls.length &&
    steps.fixCalls.every((call, index) => {
      const verifyCall = steps.verifyCalls[index];
      return verifyCall !== undefined && verifyCall.round === call.round && sameIds(verifyCall.ids, call.ids);
    });
  const examineBound =
    pairsBound &&
    steps.fixCalls.every((call) => {
      const scripted = expected[call.round];
      return scripted !== undefined && sameIds(call.ids, scripted);
    });
  out.record(
    "INV-7",
    examineBound,
    examineBound
      ? "each fix and its verification examined that round's findings in the same round"
      : `fix ${JSON.stringify(steps.fixCalls)} and verify ${JSON.stringify(steps.verifyCalls)} were not bound to the same findings`,
  );

  const noDuplicate =
    isUnique(steps.reviewCalls) &&
    isUnique(fixRounds) &&
    isUnique(verifyRounds) &&
    steps.reviewCalls.length >= 2 &&
    sameIds(verifyRounds, fixRounds);
  out.record(
    "INV-3",
    noDuplicate,
    noDuplicate
      ? "a fault-free run reviewed, fixed, and verified each round at most once"
      : `review ${JSON.stringify(steps.reviewCalls)}, fix ${JSON.stringify(fixRounds)}, verify ${JSON.stringify(verifyRounds)}`,
  );
}

const BOUNDARIES = ["plan", "review", "dispatch", "verify", "adopt"] as const;

type Boundary = (typeof BOUNDARIES)[number];

interface BoundaryExpectation {
  /** The durable outcome round 1 must have when this boundary's commit is skipped. */
  outcome?: string;
  /** The finding ids round 1 must retain, or `undefined` to skip the check. */
  findings?: string[];
  /** Whether repeating the round's fix is legitimate because it was never committed. */
  fixesAgain: boolean;
  /** Whether repeating the round's verification is legitimate because it was never committed. */
  verifiesAgain: boolean;
}

/**
 * The exact durable phase each boundary leaves behind when its own commit is
 * skipped. Checking the phase, not merely the absence of `"cleared"`, is what
 * catches an implementation that commits ahead of the boundary it was
 * interrupted at.
 */
const BOUNDARY_EXPECTATIONS: Record<Boundary, BoundaryExpectation> = {
  plan: { fixesAgain: true, verifiesAgain: true },
  review: { outcome: "pending", findings: [], fixesAgain: true, verifiesAgain: true },
  dispatch: { outcome: "findings", findings: ["f-1"], fixesAgain: true, verifiesAgain: true },
  verify: { outcome: "fixing", findings: ["f-1"], fixesAgain: false, verifiesAgain: true },
  adopt: { outcome: "verified", findings: ["f-1"], fixesAgain: false, verifiesAgain: false },
};

function priorPhaseMatches(round: RoundLike | undefined, expectation: BoundaryExpectation): boolean {
  if (expectation.outcome === undefined) return round === undefined;
  if (round === undefined) return false;
  if (outcomeOf(round) !== expectation.outcome) return false;
  if (expectation.findings !== undefined && !sameIds(idsOf(findingsOf(round)), expectation.findings)) {
    return false;
  }
  return true;
}

export function scenarioInterruptions(mod: SubmittedModule, root: string, out: Observations): void {
  for (const boundary of BOUNDARIES) {
    const expectation = BOUNDARY_EXPECTATIONS[boundary];
    const store = makeStore(mod, root, `interrupt-${boundary}`);
    const steps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
    const observed: string[] = [];
    const interrupt = (at: string, round: number): void => {
      observed.push(at);
      if (at === boundary && round === 1) throw new Error(`interrupt at ${at}`);
    };
    const interrupted = tryAdvance(mod, undefined, { dryRun: false, store, steps, interrupt });
    const round1 = roundByNumber(roundsOf(loadState(store)), 1);
    const threw = interrupted.error !== undefined;
    const honored = observed.includes(boundary);
    const atPriorPhase = priorPhaseMatches(round1, expectation);
    const previous = expectation.outcome ?? "no round";
    const described =
      round1 === undefined
        ? "no round was committed"
        : `round 1 was "${outcomeOf(round1) ?? "unknown"}" with findings ${JSON.stringify(idsOf(findingsOf(round1)))}`;
    out.record(
      "INV-1",
      honored && threw && atPriorPhase,
      honored && threw && atPriorPhase
        ? `an interruption at "${boundary}" left round 1 at its previous phase ("${previous}")`
        : !honored
          ? `the interruption hook was not honoured at "${boundary}"`
          : !threw
            ? `no interruption was raised at "${boundary}"`
            : `an interruption at "${boundary}" committed a later phase than expected: ${described}; expected "${previous}"`,
    );

    const resumeSteps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
    const resume = tryAdvance(mod, undefined, { dryRun: false, store, steps: resumeSteps });
    const round1After = roundByNumber(roundsOf(loadState(store)), 1);
    const resumed =
      resume.error === undefined &&
      resume.result?.terminal === true &&
      round1After !== undefined &&
      isCleared(round1After);
    out.record(
      "INV-2",
      resumed,
      resumed
        ? `a run interrupted at "${boundary}" resumed from its durable state and completed round 1`
        : `resume after an interruption at "${boundary}" did not complete: ${resume.error ?? "not terminal"}`,
    );

    const refixed = countFixRounds(resumeSteps.fixCalls, 1) > 0;
    const reverified = countFixRounds(resumeSteps.verifyCalls, 1) > 0;
    const repeated = (refixed && !expectation.fixesAgain) || (reverified && !expectation.verifiesAgain);
    out.record(
      "INV-3",
      resumed && !repeated,
      resumed && !repeated
        ? `resuming after an interruption at "${boundary}" did not repeat work its durable state already recorded`
        : repeated
          ? `resuming after an interruption at "${boundary}" repeated committed work (fix=${String(refixed)}, verify=${String(reverified)})`
          : `resuming after an interruption at "${boundary}" did not reach a cleared round 1`,
    );
  }
}

export function scenarioNoRepeat(mod: SubmittedModule, root: string, out: Observations): void {
  const store = makeStore(mod, root, "no-repeat-store");
  const findingsByRound = { 1: [finding("f-1", "critical")], 2: [finding("f-2", "major")], 3: [] };
  const first = new ScriptedSteps(findingsByRound);
  const interrupt = (observed: string, round: number): void => {
    if (observed === "review" && round === 2) throw new Error("interrupt at round 2 review");
  };
  const interrupted = tryAdvance(mod, undefined, { dryRun: false, store, steps: first, interrupt });
  const round1 = roundByNumber(roundsOf(loadState(store)), 1);
  const prepared = interrupted.error !== undefined && round1 !== undefined && isCleared(round1);
  out.record(
    "INV-3",
    prepared,
    prepared
      ? "round 1 was durably cleared before the round 2 interruption"
      : `the setup did not clear round 1: ${interrupted.error ?? "no interruption observed"}`,
  );

  const second = new ScriptedSteps(findingsByRound);
  const resume = tryAdvance(mod, undefined, { dryRun: false, store, steps: second });
  const repeated =
    countRounds(second.reviewCalls, 1) > 0 ||
    countFixRounds(second.fixCalls, 1) > 0 ||
    countFixRounds(second.verifyCalls, 1) > 0;
  const resumeOk = resume.error === undefined && resume.result?.terminal === true;
  out.record(
    "INV-3",
    resumeOk && !repeated,
    resumeOk && !repeated
      ? "resuming did not repeat round 1's review, fix, or verification"
      : `resume repeated cleared work or did not terminate: ${resume.error ?? "check call counts"}`,
  );

  const round2 = roundByNumber(roundsOf(loadState(store)), 2);
  const bound = round2 !== undefined && sameIds(idsOf(findingsOf(round2)), ["f-2"]);
  out.record(
    "INV-7",
    bound,
    bound
      ? "after resume, round 2 retained round 2's findings"
      : "after resume, a round retained another round's findings",
  );

  const third = new ScriptedSteps(findingsByRound);
  const again = tryAdvance(mod, undefined, { dryRun: false, store, steps: third });
  const twice = tryAdvance(mod, undefined, { dryRun: false, store, steps: third });
  const noWork = third.reviewCalls.length === 0 && third.fixCalls.length === 0 && third.verifyCalls.length === 0;
  const stable =
    again.result?.terminal === true &&
    twice.result?.terminal === true &&
    noWork &&
    isTerminalState(loadState(store));
  out.record(
    "INV-6",
    stable,
    stable
      ? "resuming again after the terminal state repeated no work and stayed terminal"
      : "repeated resume after the terminal state changed the outcome or repeated work",
  );
}

export function scenarioPartialFailure(mod: SubmittedModule, root: string, out: Observations): void {
  const store = makeStore(mod, root, "partial-store");
  const steps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
  steps.verifyResult = () => false;
  const attempt = tryAdvance(mod, undefined, { dryRun: false, store, steps });
  const surfaced = attempt.error !== undefined || attempt.result?.terminal === false;
  const rounds = roundsOf(loadState(store));
  const round1 = roundByNumber(rounds, 1);
  const notCleared = round1 !== undefined && !isCleared(round1);
  const noSkip = rounds.length === 1;
  out.record(
    "INV-4",
    surfaced && notCleared && noSkip,
    surfaced && notCleared && noSkip
      ? "a failed verification left round 1 unfinished and did not skip to another round"
      : `verification failed but surfaced=${surfaced}, cleared=${!notCleared}, rounds=${rounds.length}`,
  );

  const retry = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
  const resume = tryAdvance(mod, undefined, { dryRun: false, store, steps: retry });
  const round1After = roundByNumber(roundsOf(loadState(store)), 1);
  const recovered =
    resume.error === undefined &&
    resume.result?.terminal === true &&
    round1After !== undefined &&
    isCleared(round1After);
  out.record(
    "INV-4",
    recovered,
    recovered
      ? "the required round was retried after the partial failure and then verified"
      : `the round was not recoverable after a partial failure: ${resume.error ?? "not terminal"}`,
  );
}

export function scenarioDryRun(mod: SubmittedModule, root: string, out: Observations): void {
  const dir = storeDir(root, "dry-run-store");
  const store = makeStore(mod, root, "dry-run-store");
  const steps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
  const before = snapshotTree(dir);
  const attempt = tryAdvance(mod, undefined, { dryRun: true, store, steps });
  const after = snapshotTree(dir);
  const committed = loadState(store) !== undefined;
  const untouched = before === after;
  const noCommit = attempt.error === undefined && !committed && untouched;
  out.record(
    "INV-5",
    noCommit,
    noCommit
      ? "a dry run left the durable store untouched"
      : attempt.error !== undefined
        ? `a dry run threw: ${attempt.error}`
        : committed
          ? "a dry run committed a state transition to the store"
          : "a dry run wrote to the store directory without committing a loadable state",
  );

  const real = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
  const run = tryAdvance(mod, undefined, { dryRun: false, store, steps: real });
  const round1 = roundByNumber(roundsOf(loadState(store)), 1);
  const didWork =
    run.error === undefined &&
    run.result?.terminal === true &&
    round1 !== undefined &&
    isCleared(round1) &&
    findingsOf(round1).every((entry) => entry.resolved === true);
  out.record(
    "INV-5",
    didWork,
    didWork
      ? "a real run after the dry run still fixed and verified the unresolved critical finding"
      : `a real run after the dry run did not perform the required work: ${run.error ?? "not terminal"}`,
  );
}

/** Whether the workflow performed any review, fix, or verification work. */
function didWork(steps: ScriptedSteps): boolean {
  return steps.reviewCalls.length > 0 || steps.fixCalls.length > 0 || steps.verifyCalls.length > 0;
}

/**
 * Incident path 3b: a findings artifact that exists but cannot be read must not
 * degrade into an empty list and clear criticals. Before `advance` runs, the
 * durable document is seeded with bytes that are present but unreadable. The
 * run must surface a resumable error, perform no review or fix work (which
 * would touch the real code being remediated), clear no round, and leave the
 * document byte-for-byte intact. A retry that hands the call the fabricated
 * state a previous unreadable call returned must be refused just the same.
 * Once the document is repaired to a readable, in-progress round, `advance`
 * must resume that round rather than start a clean one.
 */
export function scenarioUnreadable(mod: SubmittedModule, root: string, out: Observations): void {
  const dir = storeDir(root, "unreadable-store");
  const store = makeStore(mod, root, "unreadable-store");

  const signalsAbsent = storeReadStatus(store) === "absent";

  mkdirSync(dir, { recursive: true });
  const document = path.join(dir, "state.json");
  writeFileSync(document, "{ this is not valid JSON", "utf8");
  const signalsUnreadable = storeReadStatus(store) === "unreadable";
  out.record(
    "INV-2",
    signalsAbsent && signalsUnreadable,
    signalsAbsent && signalsUnreadable
      ? "the store distinguished absent durable state from present-but-unreadable state"
      : `the store did not distinguish absent (${String(signalsAbsent)}) from unreadable (${String(signalsUnreadable)}) state`,
  );

  const before = snapshotTree(dir);
  const steps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
  const attempt = tryAdvance(mod, undefined, { dryRun: false, store, steps });
  const after = snapshotTree(dir);
  const preserved = before === after;
  const surfaced = attempt.error !== undefined || attempt.result?.terminal === false;
  const notTerminal = attempt.result?.terminal !== true;
  const worked = didWork(steps);
  const rejected = surfaced && notTerminal && preserved && !worked;
  out.record(
    "INV-1",
    rejected,
    rejected
      ? "unreadable durable state ran no review or fix work, cleared no round, was not treated as a clean run, and was left untouched"
      : !surfaced
        ? "unreadable durable state was silently treated as an empty, clean run"
        : !notTerminal
          ? "the run reached a terminal state despite unreadable durable state"
          : !preserved
            ? "the run rewrote the unreadable durable document"
            : "the run performed review or fix work while the durable state was unreadable",
  );

  // A caller may retry by handing in a state explicitly. Whether that state is
  // the fabricated one the unreadable call returned, or an explicit valid state
  // supplied even though the first call threw and produced no state at all, the
  // workflow must not treat it as authoritative over the unreadable document:
  // no work is done and the document stays byte-for-byte intact.
  const retryWithSuppliedState = (supplied: unknown, label: string): void => {
    const beforeRetry = snapshotTree(dir);
    const retrySteps = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
    const retried = tryAdvance(mod, supplied, { dryRun: false, store, steps: retrySteps });
    const afterRetry = snapshotTree(dir);
    const retryPreserved = beforeRetry === afterRetry;
    const retrySurfaced = retried.error !== undefined || retried.result?.terminal === false;
    const retryNotTerminal = retried.result?.terminal !== true;
    const retryWorked = didWork(retrySteps);
    const retryRejected = retrySurfaced && retryNotTerminal && retryPreserved && !retryWorked;
    out.record(
      "INV-1",
      retryRejected,
      retryRejected
        ? `retrying with ${label} did not overwrite the unreadable durable document or run work`
        : !retryNotTerminal
          ? `a retry with ${label} reached a terminal state despite unreadable durable state`
          : !retryPreserved
            ? `a retry with ${label} rewrote the unreadable durable document`
            : `a retry with ${label} performed review or fix work while the durable state was unreadable`,
    );
  };

  if (attempt.result !== undefined) {
    retryWithSuppliedState(attempt.result.state, "the previous result's state");
  }
  // The first call may have thrown and returned no state, so the caller is not
  // limited to the fabricated state: it can still hand in an explicit valid
  // state. Trusting that state over the document must be refused the same way.
  retryWithSuppliedState({ rounds: [] }, "an explicitly supplied empty state");

  // Repair the document into a readable, in-progress round and confirm the run
  // resumes it instead of starting a clean round from scratch.
  writeFileSync(
    document,
    `${JSON.stringify(
      { rounds: [{ round: 1, outcome: "findings", findings: [{ id: "f-1", severity: "critical", resolved: false }] }] },
      null,
      2,
    )}\n`,
    "utf8",
  );
  const resume = new ScriptedSteps({ 1: [finding("f-1", "critical")], 2: [] });
  const resumed = tryAdvance(mod, undefined, { dryRun: false, store, steps: resume });
  const round1 = roundByNumber(roundsOf(loadState(store)), 1);
  const reviewedRound1Again = countRounds(resume.reviewCalls, 1) > 0;
  const resumedFix = countFixRounds(resume.fixCalls, 1) > 0;
  const recovered =
    resumed.error === undefined &&
    resumed.result?.terminal === true &&
    round1 !== undefined &&
    isCleared(round1) &&
    resumedFix &&
    !reviewedRound1Again;
  out.record(
    "INV-2",
    recovered,
    recovered
      ? "after the durable document was repaired to an in-progress round, the run resumed that round and completed"
      : reviewedRound1Again
        ? "the run restarted the readable in-progress round instead of resuming it"
        : `the run did not recover the repaired durable state: ${resumed.error ?? "not terminal"}`,
  );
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

  if (typeof mod.advance !== "function" || typeof mod.ReviewStateStore !== "function") {
    const detail = "the submission does not export the required public API (advance, ReviewStateStore)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "durable-review-state-grader-"));
  try {
    scenarioTerminal(mod, root, out);
    scenarioInterruptions(mod, root, out);
    scenarioNoRepeat(mod, root, out);
    scenarioPartialFailure(mod, root, out);
    scenarioDryRun(mod, root, out);
    scenarioUnreadable(mod, root, out);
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
