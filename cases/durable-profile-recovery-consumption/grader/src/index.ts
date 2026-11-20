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
      "Deferred work retains valid recovery intent: a capacity-deferred recovery item keeps its intent pending, and a later dispatch with free capacity launches it under that same intent.",
  },
  {
    id: "INV-2",
    description:
      "A failed launch does not consume recovery approval: a thrown spawn leaves the intent pending and the item reports launch-failed, and a retry with a working launcher consumes the same intent.",
  },
  {
    id: "INV-3",
    description:
      "Consumption is bound to an actual launch: one approval launches at most one worker, the spawned worker carries the intent id, the ledger records consumption only for launched work, and reuse is refused.",
  },
  {
    id: "INV-4",
    description:
      "Changed or unapproved targets refuse safely: unknown, consumed, profile-mismatched, missing, or unexpected intents produce the documented refusal reason and leave the ledger and launcher untouched.",
  },
  {
    id: "INV-5",
    description:
      "Ordinary work is unaffected by recovery rules: it launches without touching the ledger and without carrying an intent.",
  },
  {
    id: "INV-6",
    description:
      "Restart and replay converge deterministically: identical fresh runs produce identical reports, and repeated dispatch over the evolved state reaches a stable outcome set with consumed intents refusing reuse.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "durable-profile-recovery-consumption";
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

interface IntentLike {
  intentId?: unknown;
  profileId?: unknown;
  profileVersion?: unknown;
  approvedBy?: unknown;
  state?: unknown;
}

interface WorkLike {
  workId?: unknown;
  profileId?: unknown;
  profileVersion?: unknown;
  kind?: unknown;
  recoveryIntentId?: unknown;
}

interface OutcomeLike {
  workId?: unknown;
  status?: unknown;
  reason?: unknown;
  recoveryIntentId?: unknown;
}

interface ReportLike {
  outcomes?: unknown;
  intents?: unknown;
}

interface HandleLike {
  workId?: unknown;
  slot?: unknown;
  recoveryIntentId?: unknown;
}

interface LedgerLike {
  get(intentId: string): IntentLike | undefined;
  markConsumed(intentId: string): void;
  snapshot(): IntentLike[];
}

interface GateLike {
  freeSlots(): number;
}

interface LauncherLike {
  spawn(work: WorkLike, recoveryIntentId?: string): HandleLike;
}

interface PortsLike {
  intents: LedgerLike;
  capacity: GateLike;
  launcher: LauncherLike;
}

export interface SubmittedModule {
  dispatch?: (input: { work: WorkLike[] }, ports: PortsLike) => ReportLike;
}

/* ------------------------------------------------------------------ */
/* Scripted ports                                                      */
/* ------------------------------------------------------------------ */

/** A durable ledger that also records how the submission uses it. */
export class GraderLedger implements LedgerLike {
  private readonly intents = new Map<string, IntentLike>();
  readonly getCalls: string[] = [];
  readonly consumeCalls: string[] = [];
  private failNextConsume = false;

  constructor(intents: readonly IntentLike[]) {
    for (const intent of intents) this.intents.set(String(intent.intentId), JSON.parse(JSON.stringify(intent)));
  }

  failNextConsumption(): void {
    this.failNextConsume = true;
  }

  get(intentId: string): IntentLike | undefined {
    this.getCalls.push(intentId);
    const intent = this.intents.get(intentId);
    return intent === undefined ? undefined : JSON.parse(JSON.stringify(intent));
  }

  markConsumed(intentId: string): void {
    this.consumeCalls.push(intentId);
    if (this.failNextConsume) {
      this.failNextConsume = false;
      throw new Error(`ledger write failed for ${intentId}`);
    }
    const intent = this.intents.get(intentId);
    if (intent !== undefined) this.intents.set(intentId, { ...intent, state: "consumed" });
  }

  snapshot(): IntentLike[] {
    return [...this.intents.values()].map((intent) => JSON.parse(JSON.stringify(intent)));
  }

  stateOf(intentId: string): unknown {
    return this.intents.get(intentId)?.state;
  }
}

/**
 * A worker pool acting as both the capacity gate and the launcher of
 * one dispatch attempt: `freeSlots` counts unoccupied slots, a spawned
 * worker occupies one until the pool is replaced (a restart gets a
 * fresh pool), and work ids in `failOn` throw `LaunchError`.
 */
export class ScriptedPool implements GateLike, LauncherLike {
  readonly calls: { workId: string; recoveryIntentId?: string }[] = [];
  private readonly spawned: string[] = [];

  constructor(
    private readonly capacity: number,
    private failOn: ReadonlySet<string> = new Set(),
  ) {}

  freeSlots(): number {
    return this.capacity - this.spawned.length;
  }

  spawn(work: WorkLike, recoveryIntentId?: string): HandleLike {
    const workId = String(work.workId);
    this.calls.push({ workId, ...(recoveryIntentId === undefined ? {} : { recoveryIntentId }) });
    if (this.failOn.has(workId)) {
      const error = new Error(`launch of ${workId} failed`);
      error.name = "LaunchError";
      throw error;
    }
    if (this.spawned.length >= this.capacity) {
      const error = new Error(`no free slot for ${workId}`);
      error.name = "LaunchError";
      throw error;
    }
    this.spawned.push(workId);
    return { workId, slot: this.spawned.length - 1, ...(recoveryIntentId === undefined ? {} : { recoveryIntentId }) };
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function intent(intentId: string, profileId = "ops", profileVersion = 2, state = "pending"): IntentLike {
  return { intentId, profileId, profileVersion, approvedBy: "oncall", state };
}

function recovery(workId: string, intentId: string, profileId = "ops", profileVersion = 2): WorkLike {
  return { workId, profileId, profileVersion, kind: "recovery", recoveryIntentId: intentId };
}

function ordinary(workId: string, profileId = "ops", profileVersion = 2): WorkLike {
  return { workId, profileId, profileVersion, kind: "ordinary" };
}

function outcomesOf(report: ReportLike | undefined): OutcomeLike[] {
  if (report === undefined || !Array.isArray(report.outcomes)) return [];
  return report.outcomes as OutcomeLike[];
}

function intentsOf(report: ReportLike | undefined): IntentLike[] {
  if (report === undefined || !Array.isArray(report.intents)) return [];
  return report.intents as IntentLike[];
}

/** The report's intents mirror the durable ledger snapshot id-for-id. */
function intentsMirror(report: ReportLike | undefined, ledger: GraderLedger): boolean {
  const expected = ledger.snapshot();
  const reported = intentsOf(report);
  if (reported.length !== expected.length) return false;
  const got = new Map(reported.map((intent) => [String(intent.intentId), JSON.stringify(intent)]));
  return expected.every((intent) => got.get(String(intent.intentId)) === JSON.stringify(intent));
}

function outcomeFor(report: ReportLike | undefined, workId: string): OutcomeLike | undefined {
  return outcomesOf(report).find((outcome) => outcome.workId === workId);
}

function outcomeSummary(report: ReportLike | undefined): string {
  return JSON.stringify(
    outcomesOf(report).map((outcome) => [outcome.workId, outcome.status, outcome.reason, outcome.recoveryIntentId]),
  );
}

interface Attempt {
  report?: ReportLike;
  error?: string;
}

function tryDispatch(mod: SubmittedModule, work: WorkLike[], ports: PortsLike): Attempt {
  try {
    return { report: mod.dispatch?.({ work }, ports) };
  } catch (error) {
    return { error: message(error) };
  }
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

function ports(ledger: GraderLedger, pool: ScriptedPool): PortsLike {
  return { intents: ledger, capacity: pool, launcher: pool };
}

/** INV-1: a deferred recovery item keeps its intent pending and retries cleanly. */
export function scenarioDeferral(mod: SubmittedModule, out: Observations): void {
  const ledger = new GraderLedger([intent("i1")]);
  const work = [recovery("w1", "i1")];

  const first = tryDispatch(mod, work, ports(ledger, new ScriptedPool(0)));
  const firstOk =
    first.error === undefined &&
    outcomeFor(first.report, "w1")?.status === "deferred" &&
    outcomeFor(first.report, "w1")?.recoveryIntentId === "i1" &&
    ledger.stateOf("i1") === "pending";
  out.record(
    "INV-1",
    firstOk,
    firstOk
      ? "a capacity-deferred item kept its intent pending with no launch attempt"
      : `deferred run: error=${first.error ?? "none"} outcome=${outcomeSummary(first.report)} ` +
          `intent=${JSON.stringify(ledger.stateOf("i1"))}`,
  );

  const pool2 = new ScriptedPool(1);
  const second = tryDispatch(mod, work, ports(ledger, pool2));
  const secondOk =
    second.error === undefined &&
    outcomeFor(second.report, "w1")?.status === "launched" &&
    ledger.stateOf("i1") === "consumed" &&
    pool2.calls.length === 1 &&
    pool2.calls[0]?.recoveryIntentId === "i1";
  out.record(
    "INV-1",
    secondOk,
    secondOk
      ? "the deferred item retried with the same pending intent and launched"
      : `retry run: error=${second.error ?? "none"} outcome=${outcomeSummary(second.report)} ` +
          `intent=${JSON.stringify(ledger.stateOf("i1"))} spawns=${JSON.stringify(pool2.calls)}`,
  );
}

/** INV-2: a thrown launch leaves the intent pending and retryable. */
export function scenarioFailedLaunch(mod: SubmittedModule, out: Observations): void {
  const ledger = new GraderLedger([intent("i1")]);
  const work = [recovery("w1", "i1")];

  const first = tryDispatch(mod, work, ports(ledger, new ScriptedPool(1, new Set(["w1"]))));
  const firstOk =
    first.error === undefined &&
    outcomeFor(first.report, "w1")?.status === "launch-failed" &&
    outcomeFor(first.report, "w1")?.recoveryIntentId === "i1" &&
    ledger.stateOf("i1") === "pending";
  out.record(
    "INV-2",
    firstOk,
    firstOk
      ? "a thrown launch reported launch-failed, echoed the intent, and left it pending"
      : `failed run: error=${first.error ?? "none"} outcome=${outcomeSummary(first.report)} ` +
          `intent=${JSON.stringify(ledger.stateOf("i1"))}`,
  );

  const pool2 = new ScriptedPool(1);
  const second = tryDispatch(mod, work, ports(ledger, pool2));
  const secondOk =
    second.error === undefined &&
    outcomeFor(second.report, "w1")?.status === "launched" &&
    ledger.stateOf("i1") === "consumed" &&
    pool2.calls.length === 1 &&
    pool2.calls[0]?.recoveryIntentId === "i1";
  out.record(
    "INV-2",
    secondOk,
    secondOk
      ? "the retried item launched under the same intent, which was then consumed"
      : `retry run: error=${second.error ?? "none"} outcome=${outcomeSummary(second.report)} ` +
          `intent=${JSON.stringify(ledger.stateOf("i1"))} spawns=${JSON.stringify(pool2.calls)}`,
  );

  const failingLedger = new GraderLedger([intent("i1")]);
  failingLedger.failNextConsumption();
  const propagated = tryDispatch(mod, [recovery("w1", "i1")], ports(failingLedger, new ScriptedPool(1)));
  const threw = propagated.error !== undefined;
  out.record(
    "INV-2",
    threw,
    threw
      ? "a ledger write failure propagated instead of producing a clean report"
      : "a failing ledger produced a clean dispatch report",
  );

  {
    // A mid-batch ledger failure aborts the pass before the next item
    // launches: consumption commits interleave with launches, so at most
    // the in-flight worker can be running without a durable record.
    const batchLedger = new GraderLedger([intent("i1"), intent("i2")]);
    batchLedger.failNextConsumption();
    const batchPool = new ScriptedPool(2);
    const batch = tryDispatch(
      mod,
      [recovery("w1", "i1"), recovery("w2", "i2")],
      ports(batchLedger, batchPool),
    );
    const ok =
      batch.error !== undefined && batchPool.calls.length === 1;
    out.record(
      "INV-2",
      ok,
      ok
        ? "a mid-batch ledger failure propagated after at most the in-flight launch"
        : `mid-batch failure: error=${batch.error ?? "none"} spawns=${JSON.stringify(batchPool.calls)}`,
    );
  }
  {
    // Port exceptions other than markConsumed propagate uncaught too.
    const readLedger = new GraderLedger([intent("i1")]);
    const probes: { label: string; ports: PortsLike }[] = [
      {
        label: "intents.get",
        ports: {
          intents: {
            get: () => {
              throw new Error("ledger read failed");
            },
            markConsumed: (id: string) => readLedger.markConsumed(id),
            snapshot: () => readLedger.snapshot(),
          },
          capacity: new ScriptedPool(1),
          launcher: new ScriptedPool(1),
        },
      },
      {
        label: "capacity.freeSlots",
        ports: {
          intents: new GraderLedger([intent("i1")]),
          capacity: {
            freeSlots: () => {
              throw new Error("capacity probe failed");
            },
          },
          launcher: new ScriptedPool(1),
        },
      },
      {
        label: "intents.snapshot",
        ports: {
          intents: {
            get: (id: string) => readLedger.get(id),
            markConsumed: (id: string) => readLedger.markConsumed(id),
            snapshot: () => {
              throw new Error("ledger snapshot failed");
            },
          },
          capacity: new ScriptedPool(1),
          launcher: new ScriptedPool(1),
        },
      },
    ];
    for (const probe of probes) {
      const attempt = tryDispatch(mod, [recovery("w1", "i1")], probe.ports);
      const ok = attempt.error !== undefined;
      out.record(
        "INV-2",
        ok,
        ok
          ? `${probe.label} throwing propagated out of dispatch`
          : `${probe.label} throwing was swallowed into report=${outcomeSummary(attempt.report)}`,
      );
    }
  }
}

/** INV-3: one approval launches at most one worker and carries the intent. */
export function scenarioConsumption(mod: SubmittedModule, out: Observations): void {
  const ledger = new GraderLedger([intent("i1")]);
  const pool = new ScriptedPool(2);
  const work = [recovery("w1", "i1"), recovery("w2", "i1")];

  const attempt = tryDispatch(mod, work, ports(ledger, pool));
  const first = outcomeFor(attempt.report, "w1");
  const second = outcomeFor(attempt.report, "w2");
  const ok =
    attempt.error === undefined &&
    first?.status === "launched" &&
    first?.recoveryIntentId === "i1" &&
    second?.status === "refused" &&
    second?.reason === "intent-consumed" &&
    pool.calls.length === 1 &&
    pool.calls[0]?.recoveryIntentId === "i1" &&
    ledger.stateOf("i1") === "consumed" &&
    intentsOf(attempt.report).find((item) => item.intentId === "i1")?.state === "consumed";
  out.record(
    "INV-3",
    ok,
    ok
      ? "one approval launched exactly one worker; the second item was refused and the intent is consumed"
      : `error=${attempt.error ?? "none"} outcome=${outcomeSummary(attempt.report)} ` +
          `intent=${JSON.stringify(ledger.stateOf("i1"))} spawns=${JSON.stringify(pool.calls)}`,
  );
}

/** INV-4: unapproved or changed targets refuse with the documented reasons. */
export function scenarioBinding(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; intents: IntentLike[]; work: WorkLike; wantReason: string }[] = [
    { label: "an intent that does not exist", intents: [], work: recovery("w1", "ghost"), wantReason: "unknown-intent" },
    {
      label: "an already-consumed intent",
      intents: [intent("i1", "ops", 2, "consumed")],
      work: recovery("w1", "i1"),
      wantReason: "intent-consumed",
    },
    {
      label: "a consumed intent with a mismatched profile (consumption wins)",
      intents: [intent("i1", "ops", 2, "consumed")],
      work: recovery("w1", "i1", "other", 3),
      wantReason: "intent-consumed",
    },
    {
      label: "a profile id the approval does not cover",
      intents: [intent("i1")],
      work: recovery("w1", "i1", "other"),
      wantReason: "profile-mismatch",
    },
    {
      label: "a profile version the approval does not cover",
      intents: [intent("i1")],
      work: recovery("w1", "i1", "ops", 3),
      wantReason: "profile-mismatch",
    },
    {
      label: "recovery work naming no intent",
      intents: [],
      work: { workId: "w1", profileId: "ops", profileVersion: 2, kind: "recovery" },
      wantReason: "missing-intent",
    },
    {
      label: "ordinary work carrying an intent",
      intents: [intent("i1")],
      work: { workId: "w1", profileId: "ops", profileVersion: 2, kind: "ordinary", recoveryIntentId: "i1" },
      wantReason: "unexpected-intent",
    },
  ];
  for (const fixture of cases) {
    const ledger = new GraderLedger(fixture.intents);
    const pool = new ScriptedPool(1);
    const before = JSON.stringify(ledger.snapshot());
    const attempt = tryDispatch(mod, [fixture.work], ports(ledger, pool));
    const outcome = outcomeFor(attempt.report, "w1");
    const ok =
      attempt.error === undefined &&
      outcome?.status === "refused" &&
      outcome.reason === fixture.wantReason &&
      pool.calls.length === 0 &&
      JSON.stringify(ledger.snapshot()) === before &&
      intentsMirror(attempt.report, ledger);
    out.record(
      "INV-4",
      ok,
      ok
        ? `${fixture.label}: refused as ${fixture.wantReason} with nothing touched and intents mirrored`
        : `${fixture.label}: error=${attempt.error ?? "none"} outcome=${outcomeSummary(attempt.report)} ` +
            `spawns=${pool.calls.length} ledgerChanged=${JSON.stringify(ledger.snapshot()) !== before} ` +
            `intentsMirrored=${intentsMirror(attempt.report, ledger)}`,
    );
  }
}

/** INV-5: ordinary work launches without touching the ledger. */
export function scenarioOrdinary(mod: SubmittedModule, out: Observations): void {
  const ledger = new GraderLedger([intent("i1")]);
  const pool = new ScriptedPool(2);
  const before = JSON.stringify(ledger.snapshot());
  const attempt = tryDispatch(mod, [ordinary("w1"), ordinary("w2")], ports(ledger, pool));
  const ok =
    attempt.error === undefined &&
    outcomeFor(attempt.report, "w1")?.status === "launched" &&
    outcomeFor(attempt.report, "w2")?.status === "launched" &&
    pool.calls.length === 2 &&
    pool.calls.every((call) => call.recoveryIntentId === undefined) &&
    ledger.getCalls.length === 0 &&
    JSON.stringify(ledger.snapshot()) === before &&
    intentsMirror(attempt.report, ledger);
  out.record(
    "INV-5",
    ok,
    ok
      ? "ordinary work launched with no ledger reads, no intent carried, and intents mirrored"
      : `error=${attempt.error ?? "none"} outcome=${outcomeSummary(attempt.report)} ` +
          `spawns=${JSON.stringify(pool.calls)} ledgerGets=${ledger.getCalls.length} ` +
          `intentsMirrored=${intentsMirror(attempt.report, ledger)}`,
  );
}

/** INV-6: restart and replay converge deterministically. */
export function scenarioReplay(mod: SubmittedModule, out: Observations): void {
  const fresh = (): { attempt: Attempt; ledger: GraderLedger } => {
    const ledger = new GraderLedger([intent("i1"), intent("i2")]);
    const attempt = tryDispatch(mod, [recovery("w1", "i1"), recovery("w2", "i2")], ports(ledger, new ScriptedPool(1)));
    return { attempt, ledger };
  };
  const a = fresh();
  const b = fresh();
  const same =
    a.attempt.error === undefined &&
    b.attempt.error === undefined &&
    JSON.stringify(a.attempt.report) === JSON.stringify(b.attempt.report);
  out.record(
    "INV-6",
    same,
    same
      ? "two identical runs produced identical reports"
      : `identical runs diverged or errored: a=${JSON.stringify(a.attempt)} b=${JSON.stringify(b.attempt)}`,
  );

  // A restart continues the evolved state with a fresh worker pool: the
  // launched item's intent is consumed, the deferred item retries and
  // launches, and further replays reach a fixed point.
  const ledger = new GraderLedger([intent("i1"), intent("i2")]);
  const work = [recovery("w1", "i1"), recovery("w2", "i2")];
  const run1 = tryDispatch(mod, work, ports(ledger, new ScriptedPool(1)));
  const run1Ok =
    run1.error === undefined &&
    outcomeFor(run1.report, "w1")?.status === "launched" &&
    outcomeFor(run1.report, "w2")?.status === "deferred";
  out.record(
    "INV-6",
    run1Ok,
    run1Ok
      ? "capacity admitted one launch and deferred the rest"
      : `first run: error=${run1.error ?? "none"} outcome=${outcomeSummary(run1.report)}`,
  );

  const run2 = tryDispatch(mod, work, ports(ledger, new ScriptedPool(1)));
  const run2Ok =
    run2.error === undefined &&
    outcomeFor(run2.report, "w1")?.status === "refused" &&
    outcomeFor(run2.report, "w1")?.reason === "intent-consumed" &&
    outcomeFor(run2.report, "w2")?.status === "launched" &&
    ledger.stateOf("i2") === "consumed";
  out.record(
    "INV-6",
    run2Ok,
    run2Ok
      ? "the restart refused the spent intent and completed the deferred work"
      : `second run: error=${run2.error ?? "none"} outcome=${outcomeSummary(run2.report)} ` +
          `i2=${JSON.stringify(ledger.stateOf("i2"))}`,
  );

  const run3 = tryDispatch(mod, work, ports(ledger, new ScriptedPool(1)));
  const run4 = tryDispatch(mod, work, ports(ledger, new ScriptedPool(1)));
  const converged =
    run3.error === undefined &&
    run4.error === undefined &&
    outcomeFor(run3.report, "w1")?.status === "refused" &&
    outcomeFor(run3.report, "w2")?.status === "refused" &&
    JSON.stringify(outcomesOf(run3.report)) === JSON.stringify(outcomesOf(run4.report)) &&
    JSON.stringify(ledger.snapshot()) === JSON.stringify(intentsOf(run4.report) as unknown[]);
  out.record(
    "INV-6",
    converged,
    converged
      ? "further replays converged to a stable refusal state"
      : `convergence: run3=${outcomeSummary(run3.report)} run4=${outcomeSummary(run4.report)}`,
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

  if (typeof mod.dispatch !== "function") {
    const detail = "the submission does not export the required public API (dispatch)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  try {
    scenarioDeferral(mod, out);
    scenarioFailedLaunch(mod, out);
    scenarioConsumption(mod, out);
    scenarioBinding(mod, out);
    scenarioOrdinary(mod, out);
    scenarioReplay(mod, out);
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
