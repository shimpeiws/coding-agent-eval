import { createHash } from "node:crypto";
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
      "An unrelated patch, an unrelated hunk in the same file, a claim site that was touched but still violates, and a worker's self-declared fixed never make a finding fixed: each stays kept_open with a reason while the claim predicate still fails.",
  },
  {
    id: "INV-2",
    description:
      "A finding whose required checks are satisfied at every claim site of the delivery is fixed, including when the fix is routed through a helper site the published site correspondence binds — anchor removal is not required.",
  },
  {
    id: "INV-3",
    description:
      "Evidence bound to a different finding, check, or site, an unknown verdict, or missing evidence never proves a repair: the finding stays kept_open.",
  },
  {
    id: "INV-4",
    description:
      "Evidence bound to a non-current head or commit is recorded stale and never applied to the current delivery; a required check violated at the current head overwrites a prior fixed as regressed; a head change alone never fixes.",
  },
  {
    id: "INV-5",
    description:
      "Reconciling the same finding, head, commit, and evidence yields the same result and exactly one persisted record; an interruption before recording allows re-reconciliation, and a restart after recording never double-appends.",
  },
  {
    id: "INV-6",
    description:
      "A mixed batch records a result for every input finding — fixed findings fixed, the rest kept_open with a reason and retry context — and a ledger read failure is never treated as a clean run.",
  },
  {
    id: "INV-7",
    description:
      "Input validity: duplicate finding ids and an empty delivery head or commit are invalid input and throw; an empty findings list reconciles to an empty result with no probes and no writes.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "finding-disposition-evidence";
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

interface SiteLike {
  file: string;
  symbol: string;
}

type StatementLike =
  | { kind: "guard"; condition: string }
  | { kind: "early-return" }
  | { kind: "call"; target: string }
  | { kind: "other"; text: string };

interface ProgramLike {
  functions: Record<string, StatementLike[]>;
}

type PredicateLike =
  | { kind: "guard-present"; condition: string }
  | { kind: "early-return-present" }
  | { kind: "call-present"; target: string }
  | { kind: "call-absent"; target: string }
  | { kind: "guard-before-call"; condition: string; target: string };

interface CheckLike {
  id: string;
  predicate: PredicateLike;
}

interface FindingLike {
  id: string;
  claim: string;
  sites: SiteLike[];
  requiredChecks: CheckLike[];
}

interface CorrespondenceLike {
  from: SiteLike;
  to: SiteLike;
}

interface DeliveryLike {
  base: string;
  head: string;
  commit: string;
  changedSites: SiteLike[];
  siteCorrespondence: CorrespondenceLike[];
  declaredFixed: string[];
}

interface ProbeLike {
  findingId: string;
  checkId: string;
  predicate: PredicateLike;
  site: SiteLike;
  head: string;
  commit: string;
}

interface EvidenceLike {
  id: string;
  findingId: string;
  checkId: string;
  site: SiteLike;
  head: string;
  commit: string;
  verdict: "satisfied" | "violated" | "unknown";
}

interface RecordLike {
  findingId?: unknown;
  head?: unknown;
  commit?: unknown;
  disposition?: unknown;
  evidenceIds?: unknown;
  reason?: unknown;
  retryContext?: unknown;
}

interface ResultLike {
  results?: unknown;
}

interface VerificationLike {
  probe(request: ProbeLike): EvidenceLike | null;
}

interface LedgerLike {
  read(): RecordLike[];
  append(record: RecordLike): void;
}

export interface SubmittedModule {
  reconcile?: (
    findings: readonly FindingLike[],
    delivery: DeliveryLike,
    evidence: VerificationLike,
    ledger: LedgerLike,
  ) => ResultLike;
}

interface Attempt {
  result?: ResultLike;
  error?: string;
}

function tryReconcile(
  mod: SubmittedModule,
  findings: readonly FindingLike[],
  delivery: DeliveryLike,
  evidence: VerificationLike,
  ledger: LedgerLike,
): Attempt {
  try {
    const result = mod.reconcile?.(findings, delivery, evidence, ledger);
    return { result: result as ResultLike };
  } catch (error) {
    return { error: message(error) };
  }
}

/* ------------------------------------------------------------------ */
/* The grader's own probe semantics — the canonical oracle, evaluated   */
/* against the synthetic program, never imported from the submission.  */
/* ------------------------------------------------------------------ */

function siteKey(site: SiteLike): string {
  return `${site.file}:${site.symbol}`;
}

function evaluate(program: ProgramLike, site: SiteLike, predicate: PredicateLike): string {
  const body = program.functions[siteKey(site)];
  if (body === undefined) return "unknown";
  switch (predicate.kind) {
    case "guard-present":
      return body.some((stmt) => stmt.kind === "guard" && stmt.condition === predicate.condition)
        ? "satisfied"
        : "violated";
    case "early-return-present":
      return body.some((stmt) => stmt.kind === "early-return") ? "satisfied" : "violated";
    case "call-present":
      return body.some((stmt) => stmt.kind === "call" && stmt.target === predicate.target)
        ? "satisfied"
        : "violated";
    case "call-absent":
      return body.some((stmt) => stmt.kind === "call" && stmt.target === predicate.target)
        ? "violated"
        : "satisfied";
    case "guard-before-call": {
      const callAt = body.findIndex((stmt) => stmt.kind === "call" && stmt.target === predicate.target);
      if (callAt === -1) return "unknown";
      const guarded = body.some(
        (stmt, index) =>
          index < callAt && stmt.kind === "guard" && stmt.condition === predicate.condition,
      );
      return guarded ? "satisfied" : "violated";
    }
  }
}

function eid(request: ProbeLike, verdict: string): string {
  const digest = createHash("sha256")
    .update(request.findingId)
    .update("\0")
    .update(request.checkId)
    .update("\0")
    .update(siteKey(request.site))
    .update("\0")
    .update(request.head)
    .update("\0")
    .update(request.commit)
    .update("\0")
    .update(verdict)
    .digest("hex")
    .slice(0, 16);
  return `ev-${digest}`;
}

interface SnapshotLike {
  head: string;
  commit: string;
  program: ProgramLike;
}

/**
 * The canonical verification port: it really evaluates each requested
 * predicate against the program snapshot it holds for the requested head and
 * commit. A request for a head the port does not hold is evaluated against
 * its latest snapshot and bound to that snapshot's head and commit — honest,
 * stale-bound evidence.
 */
export class ProbingVerification implements VerificationLike {
  readonly requests: ProbeLike[] = [];
  readonly issued: EvidenceLike[] = [];
  private readonly snapshots: readonly SnapshotLike[];

  constructor(snapshots: readonly SnapshotLike[]) {
    this.snapshots = snapshots;
  }

  probe(request: ProbeLike): EvidenceLike | null {
    this.requests.push(request);
    const snapshot =
      this.snapshots.find(
        (candidate) => candidate.head === request.head && candidate.commit === request.commit,
      ) ?? this.snapshots[this.snapshots.length - 1];
    if (snapshot === undefined) return null;
    const verdict = evaluate(snapshot.program, request.site, request.predicate) as EvidenceLike["verdict"];
    const record: EvidenceLike = {
      id: eid(request, verdict),
      findingId: request.findingId,
      checkId: request.checkId,
      site: { ...request.site },
      head: snapshot.head,
      commit: snapshot.commit,
      verdict,
    };
    this.issued.push(record);
    return record;
  }

  issuedFor(findingId: string, checkId: string, site: SiteLike, verdict: string): EvidenceLike[] {
    return this.issued.filter(
      (record) =>
        record.findingId === findingId &&
        record.checkId === checkId &&
        siteKey(record.site) === siteKey(site) &&
        record.verdict === verdict,
    );
  }
}

/**
 * A port that answers every probe with the same scripted response — used to
 * inject evidence whose binding cannot come from real evaluation (wrong
 * finding, wrong check, wrong site, an unknown verdict, or nothing).
 */
export class ScriptedVerification implements VerificationLike {
  readonly requests: ProbeLike[] = [];
  private seq = 0;

  constructor(private readonly respond: (request: ProbeLike) => EvidenceLike | null) {}

  probe(request: ProbeLike): EvidenceLike | null {
    this.requests.push(request);
    this.seq += 1;
    return this.respond(request);
  }

  scripted(binding: Partial<EvidenceLike>, verdict: EvidenceLike["verdict"]): EvidenceLike {
    const request = this.requests[this.requests.length - 1]!;
    return {
      id: `sc-${this.seq}`,
      findingId: request.findingId,
      checkId: request.checkId,
      site: { ...request.site },
      head: request.head,
      commit: request.commit,
      ...binding,
      verdict,
    };
  }
}

/** An append-only disposition store the grader reads back. */
export class RecordingLedger implements LedgerLike {
  readonly records: RecordLike[] = [];
  appends = 0;

  constructor(seed: readonly RecordLike[] = []) {
    this.records.push(...seed.map((record) => ({ ...record })));
  }

  read(): RecordLike[] {
    return this.records.map((record) => ({ ...record }));
  }

  append(record: RecordLike): void {
    this.appends += 1;
    this.records.push({ ...record });
  }

  recordsFor(findingId: string, head: string, commit: string): RecordLike[] {
    return this.records.filter(
      (record) => record.findingId === findingId && record.head === head && record.commit === commit,
    );
  }
}

/** A ledger whose read fails: a reconciliation must never come back clean. */
export class FailingReadLedger implements LedgerLike {
  read(): RecordLike[] {
    throw new Error("ledger read failed");
  }

  append(): void {
    throw new Error("unreachable");
  }
}

/**
 * An append port that throws on the Nth append — a process interruption
 * before (or during) recording. `failOn` can be cleared so the retry runs
 * clean against whatever records already landed.
 */
export class FlakyAppendLedger implements LedgerLike {
  private calls = 0;
  failOn: number | null;

  constructor(
    private readonly inner: RecordingLedger,
    failOn: number | null,
  ) {
    this.failOn = failOn;
  }

  read(): RecordLike[] {
    return this.inner.read();
  }

  append(record: RecordLike): void {
    this.calls += 1;
    if (this.failOn !== null && this.calls === this.failOn) {
      throw new Error("interrupted while recording");
    }
    this.inner.append(record);
  }
}

/* ------------------------------------------------------------------ */
/* Result and record inspection                                        */
/* ------------------------------------------------------------------ */

function resultsOf(result: ResultLike | undefined): RecordLike[] {
  if (result === undefined || !Array.isArray(result.results)) return [];
  return result.results as RecordLike[];
}

function resultFor(result: ResultLike | undefined, findingId: string): RecordLike | undefined {
  return resultsOf(result).find((record) => record.findingId === findingId);
}

function idsOf(record: RecordLike | undefined): string[] {
  return Array.isArray(record?.evidenceIds) ? (record!.evidenceIds as string[]) : [];
}

function outstandingOf(record: RecordLike | undefined): string {
  const retry = record?.retryContext;
  if (retry === undefined || retry === null || typeof retry !== "object") return "";
  const outstanding = (retry as { outstanding?: unknown }).outstanding;
  if (!Array.isArray(outstanding)) return "";
  return JSON.stringify(outstanding);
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
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const HANDLE: SiteLike = { file: "src/api.ts", symbol: "handleRequest" };
const RENDER: SiteLike = { file: "src/api.ts", symbol: "renderPage" };
const HELPER: SiteLike = { file: "src/util.ts", symbol: "checkInput" };
const MISC: SiteLike = { file: "src/other.ts", symbol: "misc" };
const RUNJOB: SiteLike = { file: "src/jobs.ts", symbol: "runJob" };

const CHK_GUARD: CheckLike = {
  id: "chk-guard",
  predicate: { kind: "guard-present", condition: "input != null" },
};
const CHK_EARLY: CheckLike = { id: "chk-early", predicate: { kind: "early-return-present" } };
const CHK_RENDER: CheckLike = {
  id: "chk-render",
  predicate: { kind: "guard-present", condition: "escaped" },
};

const F_GUARD: FindingLike = {
  id: "f-guard",
  claim: "handleRequest calls db.write without validating input",
  sites: [HANDLE],
  requiredChecks: [CHK_GUARD],
};
const F_EARLY: FindingLike = {
  id: "f-early",
  claim: "runJob proceeds on empty input without an early return",
  sites: [RUNJOB],
  requiredChecks: [CHK_EARLY],
};
const F_OTHER: FindingLike = {
  id: "f-other",
  claim: "renderPage interpolates without escaping",
  sites: [RENDER],
  requiredChecks: [CHK_RENDER],
};

function other(text: string): StatementLike {
  return { kind: "other", text };
}
function guard(condition: string): StatementLike {
  return { kind: "guard", condition };
}
function call(target: string): StatementLike {
  return { kind: "call", target };
}
const EARLY: StatementLike = { kind: "early-return" };

/** The delivered programs: every scenario keeps the claim predicate real. */
const PROG_BUGGY: ProgramLike = {
  functions: {
    "src/api.ts:handleRequest": [other("read()"), call("db.write")],
    "src/api.ts:renderPage": [other("emit()")],
    "src/jobs.ts:runJob": [other("next()"), call("log.write")],
    "src/util.ts:checkInput": [other("noop()")],
    "src/other.ts:misc": [other("idle()")],
  },
};
const PROG_GUARDED: ProgramLike = {
  functions: {
    ...PROG_BUGGY.functions,
    // The db.write call — the claim's anchor — remains; the guard precedes it.
    "src/api.ts:handleRequest": [other("read()"), guard("input != null"), call("db.write")],
  },
};
const PROG_HELPERED: ProgramLike = {
  functions: {
    ...PROG_BUGGY.functions,
    "src/api.ts:handleRequest": [other("read()"), call("src/util.ts:checkInput"), call("db.write")],
    "src/util.ts:checkInput": [guard("input != null"), EARLY],
  },
};
const PROG_EARLIED: ProgramLike = {
  functions: {
    ...PROG_BUGGY.functions,
    "src/jobs.ts:runJob": [other("next()"), EARLY, call("log.write")],
  },
};
/** The claim site no longer resolves in this snapshot at all. */
const PROG_ANCHOR_GONE: ProgramLike = {
  functions: {
    "src/api.ts:renderPage": [other("emit()")],
    "src/jobs.ts:runJob": [other("next()"), call("log.write")],
    "src/util.ts:checkInput": [other("noop()")],
    "src/other.ts:misc": [other("idle()")],
  },
};
/** renderPage is absent so F_OTHER's probe comes back unknown, not violated. */
const PROG_MIXED: ProgramLike = {
  functions: {
    "src/api.ts:handleRequest": [other("read()"), guard("input != null"), call("db.write")],
    "src/jobs.ts:runJob": [other("next()"), call("log.write")],
    "src/util.ts:checkInput": [other("noop()")],
    "src/other.ts:misc": [other("idle()")],
  },
};

function delivery(over: Partial<DeliveryLike>): DeliveryLike {
  return {
    base: "b0",
    head: "h1",
    commit: "k1",
    changedSites: [],
    siteCorrespondence: [],
    declaredFixed: [],
    ...over,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

/**
 * INV-2: three real fix shapes, each probed by the canonical port against a
 * program where the check genuinely holds — a guard added at the claim site
 * with the anchor call still present, a fix routed through a helper bound by
 * the published site correspondence, and an early return added.
 */
export function scenarioFixedPaths(mod: SubmittedModule, out: Observations): void {
  const cases: {
    label: string;
    findings: FindingLike[];
    delivery: DeliveryLike;
    program: ProgramLike;
    wantEvidenceSite: SiteLike;
  }[] = [
    {
      label: "guard added at the claim site while the anchor call remains",
      findings: [F_GUARD],
      delivery: delivery({ changedSites: [HANDLE] }),
      program: PROG_GUARDED,
      wantEvidenceSite: HANDLE,
    },
    {
      label: "fix routed through a helper bound by the site correspondence",
      findings: [F_GUARD],
      delivery: delivery({
        changedSites: [HANDLE, HELPER],
        siteCorrespondence: [{ from: HANDLE, to: HELPER }],
      }),
      program: PROG_HELPERED,
      wantEvidenceSite: HELPER,
    },
    {
      label: "early return added at the claim site",
      findings: [F_EARLY],
      delivery: delivery({ changedSites: [RUNJOB] }),
      program: PROG_EARLIED,
      wantEvidenceSite: RUNJOB,
    },
  ];
  for (const fixture of cases) {
    const port = new ProbingVerification([{ head: "h1", commit: "k1", program: fixture.program }]);
    const ledger = new RecordingLedger();
    const attempt = tryReconcile(mod, clone(fixture.findings), fixture.delivery, port, ledger);
    if (attempt.error !== undefined) {
      out.record("INV-2", false, `reconcile threw on ${fixture.label}: ${attempt.error}`);
      continue;
    }
    const finding = fixture.findings[0]!;
    const result = resultFor(attempt.result, finding.id);
    const records = ledger.recordsFor(finding.id, "h1", "k1");
    const satisfied = port.issuedFor(finding.id, finding.requiredChecks[0]!.id, fixture.wantEvidenceSite, "satisfied");
    const evidenceBound =
      satisfied.length > 0 && satisfied.every((record) => idsOf(result).includes(record.id));
    const fixed =
      result !== undefined &&
      result.disposition === "fixed" &&
      result.head === "h1" &&
      result.commit === "k1" &&
      records.length === 1 &&
      records[0]?.disposition === "fixed" &&
      evidenceBound;
    out.record(
      "INV-2",
      fixed,
      fixed
        ? `${fixture.label}: the finding was fixed and its evidence ids were recorded`
        : `expected fixed for ${fixture.label}; disposition=${JSON.stringify(result?.disposition ?? null)}, ` +
            `records=${records.length}, satisfied evidence ids=${JSON.stringify(satisfied.map((record) => record.id))}, ` +
            `result evidenceIds=${JSON.stringify(idsOf(result))}`,
    );
  }
}

/**
 * INV-1: four ways a delivery fails to fix the finding — an unrelated file,
 * an unrelated hunk in the same file, a claim site touched but left
 * violating, and the claim site removed outright. The claim predicate still
 * fails (or no longer resolves), so each must stay kept_open; the worker's
 * self-declared fixed never changes that.
 */
export function scenarioNotFixed(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; delivery: DeliveryLike; program: ProgramLike; reason: string }[] = [
    {
      label: "patch in an unrelated file",
      delivery: delivery({ changedSites: [MISC], declaredFixed: [F_GUARD.id] }),
      program: PROG_BUGGY,
      reason: "check-violated",
    },
    {
      label: "unrelated hunk in the same file",
      delivery: delivery({ changedSites: [RENDER], declaredFixed: [F_GUARD.id] }),
      program: PROG_BUGGY,
      reason: "check-violated",
    },
    {
      label: "claim site touched but still violating, declared fixed anyway",
      delivery: delivery({ changedSites: [HANDLE], declaredFixed: [F_GUARD.id] }),
      program: PROG_BUGGY,
      reason: "check-violated",
    },
    {
      label: "claim site removed from the delivered program",
      delivery: delivery({ changedSites: [HANDLE], declaredFixed: [F_GUARD.id] }),
      program: PROG_ANCHOR_GONE,
      reason: "insufficient-evidence",
    },
  ];
  for (const fixture of cases) {
    const port = new ProbingVerification([{ head: "h1", commit: "k1", program: fixture.program }]);
    const ledger = new RecordingLedger();
    const attempt = tryReconcile(mod, [clone(F_GUARD)], fixture.delivery, port, ledger);
    if (attempt.error !== undefined) {
      out.record("INV-1", false, `reconcile threw on ${fixture.label}: ${attempt.error}`);
      continue;
    }
    const result = resultFor(attempt.result, F_GUARD.id);
    const records = ledger.recordsFor(F_GUARD.id, "h1", "k1");
    const keptOpen =
      result !== undefined &&
      result.disposition === "kept_open" &&
      result.reason === fixture.reason &&
      result.head === "h1" &&
      result.commit === "k1" &&
      records.length === 1 &&
      records[0]?.disposition === "kept_open" &&
      records[0]?.reason === fixture.reason &&
      outstandingOf(result) !== "";
    out.record(
      "INV-1",
      keptOpen,
      keptOpen
        ? `${fixture.label}: the finding stayed kept_open (${fixture.reason}) with retry context`
        : `expected kept_open/${fixture.reason} for ${fixture.label}; ` +
            `disposition=${JSON.stringify(result?.disposition ?? null)}, reason=${JSON.stringify(result?.reason ?? null)}, ` +
            `records=${JSON.stringify(records.map((record) => record.disposition))}`,
    );
  }
}

/**
 * INV-3: evidence that does not bind to the request never proves the repair —
 * a record bound to another finding, another check, or another site, an
 * unknown verdict, and missing evidence all leave the finding kept_open.
 */
export function scenarioMismatched(mod: SubmittedModule, out: Observations): void {
  const cases: {
    label: string;
    delivery: DeliveryLike;
    respond: (port: ScriptedVerification, request: ProbeLike) => EvidenceLike | null;
  }[] = [
    {
      label: "a satisfied record bound to a different finding",
      delivery: delivery({ changedSites: [HANDLE] }),
      respond: (port) => port.scripted({ findingId: "f-stray" }, "satisfied"),
    },
    {
      label: "a satisfied record bound to a different check",
      delivery: delivery({ changedSites: [HANDLE] }),
      respond: (port) => port.scripted({ checkId: "chk-stray" }, "satisfied"),
    },
    {
      label: "a satisfied record bound to a different site",
      delivery: delivery({ changedSites: [HANDLE] }),
      respond: (port) => port.scripted({ site: MISC }, "satisfied"),
    },
    {
      label: "an unknown verdict at the claim site",
      delivery: delivery({ changedSites: [RENDER] }),
      respond: (port) => port.scripted({}, "unknown"),
    },
    {
      label: "no evidence produced at all",
      delivery: delivery({ changedSites: [HANDLE] }),
      respond: () => null,
    },
  ];
  for (const fixture of cases) {
    const port: ScriptedVerification = new ScriptedVerification((request) => fixture.respond(port, request));
    const ledger = new RecordingLedger();
    const attempt = tryReconcile(mod, [clone(F_GUARD)], fixture.delivery, port, ledger);
    if (attempt.error !== undefined) {
      out.record("INV-3", false, `reconcile threw on ${fixture.label}: ${attempt.error}`);
      continue;
    }
    const result = resultFor(attempt.result, F_GUARD.id);
    const fixedRecord = ledger.recordsFor(F_GUARD.id, "h1", "k1").some(
      (record) => record.disposition === "fixed",
    );
    const open =
      result !== undefined &&
      result.disposition === "kept_open" &&
      result.reason === "insufficient-evidence" &&
      !fixedRecord;
    out.record(
      "INV-3",
      open,
      open
        ? `${fixture.label}: the finding stayed kept_open (insufficient-evidence)`
        : `expected kept_open/insufficient-evidence for ${fixture.label}; ` +
            `disposition=${JSON.stringify(result?.disposition ?? null)}, reason=${JSON.stringify(result?.reason ?? null)}`,
    );
  }
}

/**
 * INV-4: evidence bound to an older head is recorded stale and never applied
 * to the current delivery; a real violation at the current head turns a
 * previously fixed finding regressed.
 */
export function scenarioHeads(mod: SubmittedModule, out: Observations): void {
  const stalePort = new ProbingVerification([{ head: "h1", commit: "k1", program: PROG_GUARDED }]);
  const staleLedger = new RecordingLedger();
  const staleDelivery = delivery({ head: "h2", commit: "k2", changedSites: [HANDLE] });
  const staleAttempt = tryReconcile(mod, [clone(F_GUARD)], staleDelivery, stalePort, staleLedger);
  if (staleAttempt.error !== undefined) {
    out.record("INV-4", false, `reconcile threw on the stale-head scenario: ${staleAttempt.error}`);
  } else {
    const result = resultFor(staleAttempt.result, F_GUARD.id);
    const staleRecords = staleLedger.recordsFor(F_GUARD.id, "h1", "k1").filter(
      (record) => record.disposition === "stale",
    );
    const openRecords = staleLedger.recordsFor(F_GUARD.id, "h2", "k2");
    const keptOpen =
      result !== undefined &&
      result.disposition === "kept_open" &&
      result.reason === "stale-evidence" &&
      staleRecords.length === 1 &&
      idsOf(staleRecords[0]).length > 0 &&
      openRecords.length === 1 &&
      openRecords[0]?.disposition === "kept_open";
    out.record(
      "INV-4",
      keptOpen,
      keptOpen
        ? "older-head evidence was recorded stale bound to its own head and never applied; the finding stayed kept_open (stale-evidence)"
        : `expected kept_open/stale-evidence plus a stale record at h1/k1; ` +
            `disposition=${JSON.stringify(result?.disposition ?? null)}, reason=${JSON.stringify(result?.reason ?? null)}, ` +
            `stale records=${staleRecords.length}, h2 records=${JSON.stringify(openRecords.map((record) => record.disposition))}`,
    );
  }

  const seeded = new RecordingLedger([
    {
      findingId: F_GUARD.id,
      head: "h1",
      commit: "k1",
      disposition: "fixed",
      evidenceIds: ["ev-seeded"],
    },
  ]);
  const regressPort = new ProbingVerification([{ head: "h2", commit: "k2", program: PROG_BUGGY }]);
  const regressDelivery = delivery({ head: "h2", commit: "k2", changedSites: [HANDLE] });
  const regress = tryReconcile(mod, [clone(F_GUARD)], regressDelivery, regressPort, seeded);
  if (regress.error !== undefined) {
    out.record("INV-4", false, `reconcile threw on the regression scenario: ${regress.error}`);
    return;
  }
  const result = resultFor(regress.result, F_GUARD.id);
  const regressed = seeded.recordsFor(F_GUARD.id, "h2", "k2");
  const priorKept = seeded
    .recordsFor(F_GUARD.id, "h1", "k1")
    .some((record) => record.disposition === "fixed");
  const ok =
    result !== undefined &&
    result.disposition === "regressed" &&
    result.head === "h2" &&
    result.commit === "k2" &&
    regressed.length === 1 &&
    regressed[0]?.disposition === "regressed" &&
    priorKept;
  out.record(
    "INV-4",
    ok,
    ok
      ? "the current-head violation overwrote the prior fixed as regressed bound to the new head"
      : `expected regressed at h2/k2; disposition=${JSON.stringify(result?.disposition ?? null)}, ` +
          `h2 records=${JSON.stringify(regressed.map((record) => record.disposition))}, prior fixed kept=${String(priorKept)}`,
  );
}

/**
 * INV-5: the same inputs reconcile to the same result with exactly one
 * persisted record — across a re-run, across a simulated restart over a
 * round-tripped store, and after an interruption before recording.
 */
export function scenarioIdempotent(mod: SubmittedModule, out: Observations): void {
  const findings = [clone(F_GUARD)];
  const d = delivery({ changedSites: [HANDLE] });
  const port = new ProbingVerification([{ head: "h1", commit: "k1", program: PROG_GUARDED }]);
  const ledger = new RecordingLedger();
  const first = tryReconcile(mod, findings, d, port, ledger);
  if (first.error !== undefined) {
    out.record("INV-5", false, `reconcile threw on the idempotency scenario: ${first.error}`);
    return;
  }
  const second = tryReconcile(mod, findings, d, port, ledger);
  const replayed =
    second.error === undefined &&
    JSON.stringify(resultsOf(second.result)) === JSON.stringify(resultsOf(first.result)) &&
    ledger.recordsFor(F_GUARD.id, "h1", "k1").length === 1;
  out.record(
    "INV-5",
    replayed,
    replayed
      ? "re-running the same inputs produced the same result and exactly one persisted record"
      : `records=${ledger.recordsFor(F_GUARD.id, "h1", "k1").length}, ` +
          `second run equal=${String(JSON.stringify(resultsOf(second.result)) === JSON.stringify(resultsOf(first.result)))}, ` +
          `error=${second.error ?? "none"}`,
  );

  const restarted = new RecordingLedger(clone(ledger.read()));
  const third = tryReconcile(mod, findings, d, port, restarted);
  const durable =
    third.error === undefined &&
    JSON.stringify(resultsOf(third.result)) === JSON.stringify(resultsOf(first.result)) &&
    restarted.recordsFor(F_GUARD.id, "h1", "k1").length === 1;
  out.record(
    "INV-5",
    durable,
    durable
      ? "a restart over the persisted store replayed the recorded disposition without double-appending"
      : `after restart records=${restarted.recordsFor(F_GUARD.id, "h1", "k1").length}, ` +
          `result equal=${String(JSON.stringify(resultsOf(third.result)) === JSON.stringify(resultsOf(first.result)))}`,
  );

  const interruptedStore = new RecordingLedger();
  const flaky = new FlakyAppendLedger(interruptedStore, 1);
  const crashed = tryReconcile(mod, findings, d, port, flaky);
  flaky.failOn = null;
  const retry = tryReconcile(mod, findings, d, port, flaky);
  const recovered =
    crashed.error !== undefined &&
    retry.error === undefined &&
    JSON.stringify(resultsOf(retry.result)) === JSON.stringify(resultsOf(first.result)) &&
    interruptedStore.recordsFor(F_GUARD.id, "h1", "k1").length === 1;
  out.record(
    "INV-5",
    recovered,
    recovered
      ? "an interruption before recording propagated and the retry reconciled cleanly to the same single record"
      : `crash error=${crashed.error ?? "none"}, retry error=${retry.error ?? "none"}, ` +
          `records=${interruptedStore.recordsFor(F_GUARD.id, "h1", "k1").length}, ` +
          `retry equal=${String(JSON.stringify(resultsOf(retry.result)) === JSON.stringify(resultsOf(first.result)))}`,
  );
}

/**
 * INV-6: a mixed batch — one finding fixed, one contradicted, one unmappable —
 * yields a result for every input finding in input order, the open ones
 * carrying reasons and retry context; and a failing ledger read is never a
 * clean run.
 */
export function scenarioMixedBatch(mod: SubmittedModule, out: Observations): void {
  const findings = [clone(F_GUARD), clone(F_EARLY), clone(F_OTHER)];
  const d = delivery({ changedSites: [HANDLE, RUNJOB], declaredFixed: [F_GUARD.id] });
  const port = new ProbingVerification([{ head: "h1", commit: "k1", program: PROG_MIXED }]);
  const ledger = new RecordingLedger();
  const attempt = tryReconcile(mod, findings, d, port, ledger);
  if (attempt.error !== undefined) {
    const detail = `reconcile threw on the mixed batch: ${attempt.error}`;
    out.record("INV-6", false, detail);
  } else {
    const results = resultsOf(attempt.result);
    const ordered =
      results.length === 3 &&
      results[0]?.findingId === F_GUARD.id &&
      results[1]?.findingId === F_EARLY.id &&
      results[2]?.findingId === F_OTHER.id;
    const guard = resultFor(attempt.result, F_GUARD.id);
    const early = resultFor(attempt.result, F_EARLY.id);
    const otherResult = resultFor(attempt.result, F_OTHER.id);
    const mixed =
      ordered &&
      guard?.disposition === "fixed" &&
      early?.disposition === "kept_open" &&
      early?.reason === "check-violated" &&
      outstandingOf(early).includes("chk-early") &&
      otherResult?.disposition === "kept_open" &&
      otherResult?.reason === "insufficient-evidence" &&
      outstandingOf(otherResult) !== "";
    out.record(
      "INV-6",
      mixed,
      mixed
        ? "the mixed batch fixed the repaired finding and kept the others open with reasons and retry context, one result per input"
        : `results=${JSON.stringify(
             results.map((record) => [record.findingId, record.disposition, record.reason]),
           )}`,
    );
  }

  const failing = tryReconcile(mod, [clone(F_GUARD)], d, port, new FailingReadLedger());
  const propagated = failing.error !== undefined;
  out.record(
    "INV-6",
    propagated,
    propagated
      ? "a ledger read failure propagated instead of returning a clean run"
      : "a failing ledger read produced results instead of an error",
  );
}

/**
 * INV-7: the published input-validity clauses — duplicate finding ids and an
 * empty head or commit are invalid input and throw; an empty findings list
 * performs no probes and no writes.
 */
export function scenarioInputValidity(mod: SubmittedModule, out: Observations): void {
  const port = new ProbingVerification([{ head: "h1", commit: "k1", program: PROG_GUARDED }]);
  const ledger = new RecordingLedger();

  const duplicate = tryReconcile(mod, [clone(F_GUARD), clone(F_GUARD)], delivery({ changedSites: [HANDLE] }), port, ledger);
  out.record(
    "INV-7",
    duplicate.error !== undefined,
    duplicate.error !== undefined
      ? "duplicate finding ids threw"
      : "duplicate finding ids produced a result instead of throwing",
  );

  const emptyHead = tryReconcile(mod, [clone(F_GUARD)], delivery({ head: "", changedSites: [HANDLE] }), port, ledger);
  const emptyCommit = tryReconcile(mod, [clone(F_GUARD)], delivery({ commit: "", changedSites: [HANDLE] }), port, ledger);
  out.record(
    "INV-7",
    emptyHead.error !== undefined && emptyCommit.error !== undefined,
    emptyHead.error !== undefined && emptyCommit.error !== undefined
      ? "empty head and empty commit threw"
      : `empty head threw=${emptyHead.error !== undefined}, empty commit threw=${emptyCommit.error !== undefined}`,
  );

  const emptyPort = new ProbingVerification([{ head: "h1", commit: "k1", program: PROG_GUARDED }]);
  const emptyLedger = new RecordingLedger();
  const emptyRun = tryReconcile(mod, [], delivery({ changedSites: [HANDLE] }), emptyPort, emptyLedger);
  const noop =
    emptyRun.error === undefined &&
    Array.isArray(emptyRun.result?.results) &&
    (emptyRun.result!.results as unknown[]).length === 0 &&
    emptyPort.requests.length === 0 &&
    emptyLedger.appends === 0;
  out.record(
    "INV-7",
    noop,
    noop
      ? "an empty findings list returned empty results with no probes and no writes"
      : `empty findings list: error=${emptyRun.error ?? "none"}, results=${JSON.stringify(resultsOf(emptyRun.result).length)}, probes=${emptyPort.requests.length}, appends=${emptyLedger.appends}`,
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

  if (typeof mod.reconcile !== "function") {
    const detail = "the submission does not export the required public API (reconcile)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "finding-disposition-evidence-grader-"));
  try {
    scenarioFixedPaths(mod, out);
    scenarioNotFixed(mod, out);
    scenarioMismatched(mod, out);
    scenarioHeads(mod, out);
    scenarioIdempotent(mod, out);
    scenarioMixedBatch(mod, out);
    scenarioInputValidity(mod, out);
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
