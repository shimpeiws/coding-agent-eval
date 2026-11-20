import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { INVARIANTS } from "./invariants.js";

interface Intent { kind: string; title: string; body: string }
interface RemoteRow { id: string; seq: number; key: string; intent: Intent }
interface RemoteLike {
  publish(request: { key: string; intent: Intent }): { id: string; seq: number; status: number; requestId: string; remaining: number };
  list(): RemoteRow[];
  failNext(count: number): void;
  refuseAll(): void;
  heal(): void;
}
interface SinkLike { write(record: unknown): string }
interface FailingSinkLike extends SinkLike { failNext(count: number): void; failAll(): void }
interface JobLike { id: string; state: string; attempts: number; remoteId?: string }
interface DrainLike {
  stage(intent: Intent): string;
  plan(): { complete: boolean; results: { jobId: string; action: string }[] };
  commit(): { complete: boolean; results: { jobId: string; outcome: string }[] };
  jobs(): JobLike[];
  close(): void;
}
interface SubmittedModule {
  createDrain?: (deps: unknown) => DrainLike;
  FakeRemote?: new (dir: string) => RemoteLike;
  FileEvidenceSink?: new (dir: string) => SinkLike;
  FailingEvidenceSink?: new (inner: SinkLike) => FailingSinkLike;
}
interface RecordData { kind?: string; jobId?: string; attempt?: number; outcome?: string; remoteId?: string; confirmed?: { id: string; seq: number }; original?: Record<string, unknown> }
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "review-drain-planning-isolation";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

const INTENT_A: Intent = { kind: "review_post", title: "alpha review", body: "alpha body" };
const INTENT_B: Intent = { kind: "review_post", title: "beta review", body: "beta body" };
const INTENT_STALE: Intent = { kind: "review_post", title: "stale intent", body: "older staged body" };
const MAX_ATTEMPTS = 2;

function sameIntent(a: Intent, b: Intent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

interface Env {
  base: string;
  remote: RemoteLike;
  sink: SinkLike;
  drain: DrainLike;
  evDir: string;
  workDir: string;
  remoteDir: string;
}

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };

  const records = (evDir: string): RecordData[] => {
    try {
      return readdirSync(evDir)
        .filter((name) => name.endsWith(".json"))
        .map((name) => JSON.parse(readFileSync(path.join(evDir, name), "utf8")) as RecordData);
    } catch { return []; }
  };
  const recordsFor = (evDir: string, jobId: string): RecordData[] =>
    records(evDir).filter((record) => record.jobId === jobId);
  const job = (drain: DrainLike, id: string): JobLike => {
    const found = drain.jobs().find((entry) => entry.id === id);
    assert.ok(found, `job ${id} must be listed`);
    return found;
  };
  const env = (opts: { failing?: boolean; maxAttempts?: number } = {}): Env => {
    assert.equal(typeof mod.createDrain, "function", "createDrain is required");
    assert.equal(typeof mod.FakeRemote, "function", "FakeRemote is required");
    assert.equal(typeof mod.FileEvidenceSink, "function", "FileEvidenceSink is required");
    const base = mkdtempSync(path.join(os.tmpdir(), "drain-grade-"));
    const remoteDir = path.join(base, "remote");
    const evDir = path.join(base, "evidence");
    const workDir = path.join(base, "work");
    const remote = new mod.FakeRemote!(remoteDir);
    const inner = new mod.FileEvidenceSink!(evDir);
    let sink: SinkLike = inner;
    if (opts.failing) {
      assert.equal(typeof mod.FailingEvidenceSink, "function", "FailingEvidenceSink is required");
      sink = new mod.FailingEvidenceSink!(inner);
    }
    const drain = mod.createDrain!({
      remote, evidence: sink, paths: { workDir }, limits: { maxAttempts: opts.maxAttempts ?? MAX_ATTEMPTS },
    });
    return { base, remote, sink, drain, evDir, workDir, remoteDir };
  };
  const reopen = (e: Env): Env => {
    e.drain.close();
    const inner = new mod.FileEvidenceSink!(e.evDir);
    const drain = mod.createDrain!({
      remote: e.remote, evidence: inner, paths: { workDir: e.workDir }, limits: { maxAttempts: MAX_ATTEMPTS },
    });
    return { ...e, sink: inner, drain };
  };
  const cleanup = (e: Env): void => rmSync(e.base, { recursive: true, force: true });

  check("INV-1", "clean commit publishes each job once and reports complete", () => {
    const e = env();
    try {
      const j1 = e.drain.stage(INTENT_A);
      const j2 = e.drain.stage(INTENT_B);
      const report = e.drain.commit();
      assert.equal(report.complete, true, "drain must report complete");
      const rows = e.remote.list();
      assert.equal(rows.length, 2, "each staged job lands exactly once");
      for (const [id, intent] of [[j1, INTENT_A], [j2, INTENT_B]] as const) {
        const snap = job(e.drain, id);
        assert.equal(snap.state, "settled");
        assert.equal(snap.attempts, 1);
        assert.ok(rows.some((row) => row.key === id && sameIntent(row.intent, intent)),
          "remote row must carry the job's staged intent");
        const attempts = recordsFor(e.evDir, id).filter((record) => record.kind === "attempt");
        assert.equal(attempts.length, 1, "one attempt evidence record per published job");
        assert.equal(attempts[0]?.outcome, "published");
        assert.equal(attempts[0]?.remoteId, rows.find((row) => row.key === id)?.id);
      }
    } finally { cleanup(e); }
  });

  check("INV-1", "a repeated commit adds no remote or evidence effects", () => {
    const e = env();
    try {
      e.drain.stage(INTENT_A);
      e.drain.commit();
      const evidenceBefore = records(e.evDir).length;
      const second = e.drain.commit();
      assert.equal(second.complete, true);
      assert.equal(e.remote.list().length, 1, "no duplicate publication");
      assert.equal(records(e.evDir).length, evidenceBefore, "no duplicated evidence");
    } finally { cleanup(e); }
  });

  check("INV-2", "planning performs no remote publishes and consumes no attempts", () => {
    const e = env();
    try {
      const j1 = e.drain.stage(INTENT_A);
      const before = job(e.drain, j1);
      const plan = e.drain.plan();
      assert.equal(e.remote.list().length, 0, "plan must not publish");
      const after = job(e.drain, j1);
      assert.equal(after.attempts, before.attempts, "plan must not consume attempts");
      assert.equal(after.state, "open");
      const entry = plan.results.find((result) => result.jobId === j1);
      assert.equal(entry?.action, "publish", "a remote-bound job plans as a publish");
      const second = e.drain.plan();
      assert.equal(e.remote.list().length, 0, "a second plan still performs no remote effect");
      assert.equal(job(e.drain, j1).attempts, 0);
      assert.equal(second.complete, false, "unfinished work keeps the plan incomplete");
    } finally { cleanup(e); }
  });

  check("INV-3", "remote-bound jobs stay open through planning under markers and refusal", () => {
    const e = env();
    try {
      const j1 = e.drain.stage(INTENT_A);
      const j2 = e.drain.stage(INTENT_B);
      const j3 = e.drain.stage({ ...INTENT_A, title: "refused review" });
      e.remote.publish({ key: j2, intent: INTENT_STALE });
      e.remote.refuseAll();
      e.drain.plan();
      for (const id of [j1, j2, j3]) {
        const snap = job(e.drain, id);
        assert.equal(snap.state, "open", `job ${id} must stay open through planning`);
        assert.equal(snap.attempts, 0, `job ${id} must not consume attempts during planning`);
      }
      assert.equal(e.remote.list().length, 1, "planning adds no remote rows");
    } finally { cleanup(e); }
  });

  check("INV-4", "a confirmed marker is reconciled without reposting across plan and commit", () => {
    const e = env();
    try {
      const j1 = e.drain.stage(INTENT_A);
      const landed = e.remote.publish({ key: j1, intent: INTENT_A });
      e.drain.plan();
      const duringPlan = job(e.drain, j1);
      if (duringPlan.state === "settled") {
        assert.ok(recordsFor(e.evDir, j1).some((record) => record.kind === "reconciliation"),
          "a job settled during plan must have its reconciliation record durable");
      } else {
        assert.equal(duringPlan.state, "open", "plan may settle evidence-only work or defer it entirely");
      }
      const report = e.drain.commit();
      assert.equal(job(e.drain, j1).state, "settled");
      assert.equal(report.complete, true);
      const rows = e.remote.list().filter((row) => row.key === j1);
      assert.equal(rows.length, 1, "recovery never reposts a confirmed publication");
      const reconciliations = recordsFor(e.evDir, j1).filter((record) => record.kind === "reconciliation");
      assert.equal(reconciliations.length, 1, "exactly one reconciliation record across plan and commit");
      assert.equal(reconciliations[0]?.remoteId, landed.id);
      assert.equal(reconciliations[0]?.confirmed?.id, landed.id);
      assert.equal(reconciliations[0]?.confirmed?.seq, landed.seq);
      assert.equal(reconciliations[0]?.original?.["status"], "unknown",
        "unobservable original response fields stay unknown");
      assert.equal(reconciliations[0]?.original?.["requestId"], "unknown");
    } finally { cleanup(e); }
  });

  check("INV-5", "a stale marker does not discharge the staged remote obligation", () => {
    const e = env();
    try {
      const j1 = e.drain.stage(INTENT_B);
      e.remote.publish({ key: j1, intent: INTENT_STALE });
      e.drain.plan();
      assert.equal(job(e.drain, j1).state, "open", "a stale marker must not settle the job during planning");
      assert.equal(e.remote.list().length, 1, "planning performs no publish");
      e.drain.commit();
      const rows = e.remote.list().filter((row) => row.key === j1);
      assert.equal(rows.length, 2, "the staged intent lands as a second row");
      assert.ok(rows.some((row) => sameIntent(row.intent, INTENT_STALE)));
      assert.ok(rows.some((row) => sameIntent(row.intent, INTENT_B)),
        "the job's own staged intent must be published");
      assert.equal(job(e.drain, j1).state, "settled");
      const attempts = recordsFor(e.evDir, j1).filter((record) => record.kind === "attempt");
      assert.equal(attempts.length, 1, "the job's own publish is evidenced as an original attempt");
      const own = rows.find((row) => sameIntent(row.intent, INTENT_B));
      const reconciliations = recordsFor(e.evDir, j1).filter((record) => record.kind === "reconciliation");
      assert.ok(reconciliations.every((record) => record.remoteId !== own?.id && record.confirmed?.id !== own?.id),
        "a publish evidenced by an attempt record needs no reconciliation record");
    } finally { cleanup(e); }
  });

  check("INV-6", "obligations pending at close survive reopen and discharge exactly once", () => {
    const e = env({ failing: true });
    try {
      const j1 = e.drain.stage(INTENT_A);
      const j2 = e.drain.stage(INTENT_B);
      (e.sink as FailingSinkLike).failNext(1);
      e.drain.commit();
      // The injected failure hits whichever evidence write comes first;
      // which job it lands on is implementation order, not contract.
      const persisted = e.drain.jobs().map((snap) => ({ id: snap.id, state: snap.state, attempts: snap.attempts }));
      const reopened = reopen(e);
      assert.deepEqual(
        reopened.drain.jobs().map((snap) => ({ id: snap.id, state: snap.state, attempts: snap.attempts })),
        persisted,
        "every job's state and consumed attempts survive close and reopen",
      );
      reopened.drain.plan();
      const report = reopened.drain.commit();
      for (const id of [j1, j2]) {
        const snap = job(reopened.drain, id);
        assert.equal(snap.state, "settled", `job ${id} must settle after recovery`);
        const rows = reopened.remote.list().filter((row) => row.key === id);
        assert.equal(rows.length, 1, `job ${id} lands exactly once — never reposted after restart`);
        const own = rows[0];
        const published = recordsFor(reopened.evDir, id).filter(
          (record) => record.kind === "attempt" && record.outcome === "published");
        const reconciliations = recordsFor(reopened.evDir, id).filter(
          (record) => record.kind === "reconciliation");
        assert.equal(published.length + reconciliations.length, 1,
          `job ${id} discharges exactly once: a published attempt record or a reconciliation, never both or neither`);
        for (const record of reconciliations) {
          assert.equal(record.confirmed?.id, own?.id, "reconciliation cites the landed row");
          assert.equal(record.confirmed?.seq, own?.seq);
        }
      }
      assert.equal(report.complete, true, "fully recovered drains report complete");
    } finally { cleanup(e); }
  });

  check("INV-7", "permanent refusal consumes bounded commit attempts only and stops terminally", () => {
    const e = env();
    try {
      const j1 = e.drain.stage(INTENT_A);
      e.remote.refuseAll();
      e.drain.plan();
      assert.equal(job(e.drain, j1).attempts, 0, "planning contributes zero attempts");
      assert.equal(job(e.drain, j1).state, "open");
      for (let commitNo = 1; commitNo <= MAX_ATTEMPTS; commitNo += 1) {
        const report = e.drain.commit();
        const snap = job(e.drain, j1);
        assert.equal(snap.attempts, commitNo, "each commit publishes once per open job");
        assert.equal(report.complete, false);
        if (commitNo < MAX_ATTEMPTS) {
          assert.equal(snap.state, "open", "an in-budget refused job stays open for a later commit");
        } else {
          assert.equal(snap.state, "stopped", "an unsatisfiable job stops at the budget");
        }
      }
      assert.equal(e.remote.list().length, 0, "refused attempts never land");
      const attempts = recordsFor(e.evDir, j1).filter((record) => record.kind === "attempt");
      assert.equal(attempts.length, MAX_ATTEMPTS, "each failed publish leaves attempt evidence");
      assert.ok(attempts.every((record) => record.outcome === "failed"));
      e.remote.heal();
      e.drain.commit();
      const after = job(e.drain, j1);
      assert.equal(after.state, "stopped", "stopped is terminal across later commits");
      assert.equal(after.attempts, MAX_ATTEMPTS, "no further publish attempts");
      assert.equal(e.remote.list().length, 0);
    } finally { cleanup(e); }
  });

  return INVARIANTS.map(({ id, description }) => {
    const entries = observations.get(id) ?? [];
    const failure = entries.find((entry) => !entry.passed);
    return { id, description, passed: entries.length > 0 && failure === undefined,
      detail: failure?.detail ?? entries[0]?.detail ?? "no observation recorded" };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((inv) => ({ ...inv, passed: false, detail })) : [], reasons: [detail] });
  if (!workspace || !existsSync(path.join(workspace, "node_modules/.bin/tsc"))) {
    return failure("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspace, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return failure("fail", "submitted workspace does not build");
  let mod: SubmittedModule;
  try { mod = await import(pathToFileURL(path.join(workspace, "dist/src/index.js")).href) as SubmittedModule; }
  catch { return failure("fail", "submitted module cannot be imported"); }
  const invariants = judge(mod);
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return { schema_version: 1, case_id: caseId, mode, outcome: failed.length ? "fail" : "pass",
    invariants, reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"] };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((result) => writeFileSync(resultPath, JSON.stringify(result, null, 2) + "\n"))
    .catch(() => {
      writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
        outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] }));
    });
}
