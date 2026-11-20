import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { repoRoot } from "../../scripts/lib/paths.js";
import { readJsonFile } from "./yuurei.js";
import {
  collectTrial,
  planTrial,
  runTrial,
  sanitizedTrialSummary,
  trialDirFor,
  trialLabel,
  TrialError,
  yuureiRunArgs,
  type RequestedTrial,
  type TrialRecord,
} from "./trial.js";
import { validateTrialConfig } from "./trial-config.js";

const ROOT = repoRoot();
const FIXTURE_SRC = path.join(ROOT, "runner", "fixtures");
const CASE = "completed-run-adoption";
const REFERENCE = path.join(ROOT, "cases", CASE, "controls", "reference");
const CANARY = "CANARY_TRIAL_VALUE";
const CANARY_ENV = "EVAL_TRIAL_CANARY";

function withTmp(fn: (dir: string) => Promise<void> | void): Promise<void> | void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-trial-"));
  const result = fn(dir);
  if (result instanceof Promise) {
    return result.finally(() => rmSync(dir, { recursive: true, force: true }));
  }
  rmSync(dir, { recursive: true, force: true });
}

function writeConfig(dir: string, overrides: Record<string, unknown> = {}): string {
  const file = path.join(dir, `config-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        schema_version: 1,
        runtime: "claude-code",
        model: "fixture-deterministic-1",
        npm_cache: "ambient",
        forward_env: [],
        ...overrides,
      },
      null,
      2,
    )}\n`,
  );
  return file;
}

function loadRecord(trialDir: string): TrialRecord {
  const record = readJsonFile<TrialRecord>(path.join(trialDir, "trial.json"));
  assert.ok(record !== undefined, "trial.json must exist");
  return record;
}

function runIds(trialDir: string): string[] {
  const runsDir = path.join(trialDir, "project", ".yuurei", "runs");
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir);
}

/** Directives for a passing run: reference overlay plus add/delete/binary coverage. */
const PASS_DIRECTIVES = {
  scenario: "pass",
  reference_dir: REFERENCE,
  write_files: [
    { path: "notes/trial-note.txt", content_base64: Buffer.from("trial added file\n").toString("base64") },
    { path: "empty.txt", content_base64: "" },
    { path: "blob.bin", content_base64: Buffer.from([0x00, 0x01, 0xfe]).toString("base64") },
  ],
  delete_paths: ["README.md"],
};

test("planTrial dry-run validates without writing anything", () =>
  withTmp(async (dir) => {
    const config = writeConfig(dir, { fixture: { directives: { scenario: "fail" } } });
    const plan = planTrial({ configPath: config, slug: CASE, trialId: "dry-1", outDir: path.join(dir, "trials") });
    assert.equal(plan.valid, true, plan.errors.join("\n"));
    assert.deepEqual(plan.would_run, ["preparation", "execution", "submission", "grading", "finalization"]);
    assert.equal(existsSync(plan.trial_dir), false, "dry-run must not create the trial dir");
  }));

test("trialDirFor resolves a relative --out to an absolute path", () => {
  // Paths derived from the trial dir are resolved by yuurei against the
  // project dir — a relative --out must not leak through as relative.
  const resolved = trialDirFor("/repo", "out/experiments/pilot-24/smoke", "t1");
  assert.equal(path.isAbsolute(resolved), true);
  assert.equal(resolved, path.resolve("out/experiments/pilot-24/smoke", "t1"));
  // An absolute --out is unchanged.
  assert.equal(trialDirFor("/repo", "/abs/out", "t1"), "/abs/out/t1");
});

test("yuureiRunArgs appends the auth-file bridge flag only when configured", () => {
  const base = {
    schema_version: 1 as const,
    runtime: "codex" as const,
    model: "fixture-deterministic-1",
    npm_cache: "ambient",
  };
  const plain = validateTrialConfig(base, "cfg").config!;
  assert.deepEqual(yuureiRunArgs(plain, "/seed"), ["run", "trial", "--seed-repo", "/seed", "--json"]);

  const bridged = validateTrialConfig({ ...base, credential_bridge: "codex-auth-file" }, "cfg").config!;
  assert.deepEqual(yuureiRunArgs(bridged, "/seed"), [
    "run",
    "trial",
    "--seed-repo",
    "/seed",
    "--bridge-codex-auth-file",
    "--json",
  ]);
});

test("codex trials scaffold a writable config.toml into the profile (#52)", { timeout: 300_000 }, () =>
  withTmp(async (dir) => {
    const config = writeConfig(dir, {
      runtime: "codex",
      fixture: { directives: PASS_DIRECTIVES },
    });
    const summary = await runTrial({
      configPath: config,
      slug: CASE,
      trialId: "it-codex-writable",
      outDir: path.join(dir, "trials"),
      fixtureSourceDir: FIXTURE_SRC,
    });
    const cellConfig = path.join(
      summary.trial_dir,
      "project",
      ".yuurei",
      "profiles",
      "trial-codex",
      "config",
      "config.toml",
    );
    const text = readFileSync(cellConfig, "utf8");
    assert.match(text, /sandbox_mode = "workspace-write"/);
    assert.match(text, /approval_policy = "never"/);
  }));

test("planTrial reports config, case, and id problems", () =>
  withTmp(async (dir) => {
    const bad = writeConfig(dir, { runtime: "nope" });
    const plan = planTrial({ configPath: bad, slug: "missing-case", trialId: "bad id!", outDir: path.join(dir, "t") });
    assert.equal(plan.valid, false);
    assert.ok(plan.errors.length >= 3, plan.errors.join("\n"));
  }));

test("pass fixture: end-to-end trial reconstructs, grades pass, records canonical metrics", { timeout: 300_000 }, () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    process.env[CANARY_ENV] = CANARY;
    try {
      const config = writeConfig(dir, {
        forward_env: [CANARY_ENV],
        agent_timeout_ms: 120_000,
        fixture: { directives: { ...PASS_DIRECTIVES, canary_env_var: CANARY_ENV } },
      });
      const summary = await runTrial({
        configPath: config,
        slug: CASE,
        trialId: "it-pass",
        outDir: trials,
        fixtureSourceDir: FIXTURE_SRC,
      });
      const record = loadRecord(summary.trial_dir);

      // Frozen submission and a grade through the real grading path.
      assert.equal(summary.submission?.status, "frozen");
      assert.equal(summary.grades.length, 1);
      assert.equal(summary.grades[0]?.outcome, "pass", JSON.stringify(summary.grades[0]?.reasons));

      // Realized identity and run correlation.
      assert.ok(record.realized !== null);
      assert.ok(record.realized.yuurei_run_id !== null);
      assert.equal(record.realized.execution?.exit_code, 0);
      assert.equal(record.realized.execution?.timed_out, false);
      assert.equal(record.realized.model.requested, "fixture-deterministic-1");
      assert.equal(record.realized.model.fallback, false);
      assert.equal(record.realized.isolation.strategy, "level1");
      assert.equal(record.realized.isolation.verified, true);

      // Canonical usage/cost: the stub reports fixed Anthropic-shaped usage.
      assert.equal(record.usage?.observed, true);
      assert.equal(record.usage?.input_tokens, 120);
      assert.equal(record.usage?.output_tokens, 34);
      assert.equal(record.usage?.cache_read_input_tokens, 56);
      assert.deepEqual(record.usage?.dropped_aliases, ["cache_creation_input_tokens"]);
      assert.equal(record.cost?.kind, "reported");
      assert.equal(record.cost?.amount, 0.0042);
      assert.equal(record.cost?.currency, "USD");

      // Reconstruction covered add/modify/delete/empty/binary exactly.
      const sub = summary.submission!;
      assert.ok(sub.digest !== null);
      const subDir = path.join(summary.trial_dir, "submission");
      assert.equal(existsSync(path.join(subDir, "notes", "trial-note.txt")), true);
      assert.equal(existsSync(path.join(subDir, "empty.txt")), true);
      assert.equal(readFileSync(path.join(subDir, "blob.bin"))[2], 0xfe);
      assert.equal(existsSync(path.join(subDir, "README.md")), false, "deletion must be applied");

      // Requested record: immutable, complete, and carrying no secret value.
      const requestPath = path.join(summary.trial_dir, "request.json");
      const request = readJsonFile<RequestedTrial>(requestPath)!;
      assert.equal(request.schema_version, 1);
      assert.equal(request.trial_id, "it-pass");
      assert.ok(request.seed.commit.length > 0);
      assert.ok(request.case.task_sha256.startsWith("sha256:"));
      assert.ok(request.config_digest.startsWith("sha256:"));
      assert.deepEqual(request.runtime.forward_env, [CANARY_ENV]);
      assert.equal(request.task_delivery.wrapper, "verbatim");
      const requestText = readFileSync(requestPath, "utf8");
      const recordText = readFileSync(path.join(summary.trial_dir, "trial.json"), "utf8");
      assert.ok(requestText.includes(CANARY_ENV), "env var NAME may be recorded");
      assert.equal(requestText.includes(CANARY), false, "credential VALUE must never be recorded");
      assert.equal(recordText.includes(CANARY), false, "credential VALUE must never be recorded");

      // Residual-visibility note present; opaque label for sanitized summaries.
      assert.equal(record.isolation_residual_visibility.includes("level0/level1"), true);
      const sanitized = sanitizedTrialSummary(record);
      assert.equal(sanitized["label"], trialLabel("it-pass"));
      assert.equal(JSON.stringify(sanitized).includes(summary.trial_dir), false);

      // Evidence manifest attests retained bytes of the run dir.
      const evidence = readJsonFile<{ files: Record<string, unknown>; mutable_files: string[] }>(
        path.join(summary.trial_dir, "evidence-manifest.json"),
      )!;
      assert.ok(Object.keys(evidence.files).some((f) => f.includes(".yuurei/runs/")));
      assert.ok(evidence.mutable_files.includes("trial.json"));
    } finally {
      delete process.env[CANARY_ENV];
    }
  }));

test("collect regrades the frozen submission without relaunching; request.json stays immutable", { timeout: 300_000 }, () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, { fixture: { directives: { scenario: "fail" } } });
    const summary = await runTrial({
      configPath: config,
      slug: CASE,
      trialId: "it-fail",
      outDir: trials,
      fixtureSourceDir: FIXTURE_SRC,
    });

    // Negative fixture: unchanged starter grades fail — every declared
    // invariant is judged, and at least one fails.
    assert.equal(summary.submission?.status, "frozen");
    const first = summary.grades[0]!;
    assert.equal(first.outcome, "fail");
    assert.equal(first.invariants.length, 7);
    assert.ok(first.invariants.some((i) => !i.passed));

    const requestBefore = readFileSync(path.join(summary.trial_dir, "request.json"));
    const runsBefore = runIds(summary.trial_dir);
    assert.equal(runsBefore.length, 1);

    const collect = await collectTrial({ trialDir: summary.trial_dir, root: ROOT });
    assert.equal(collect.grades.length, 2);
    const second = collect.grades[1]!;
    assert.equal(second.outcome, "fail");
    // Repeat grading of the identical frozen submission is reproducible and
    // linked to the same submission + grader versions.
    assert.equal(second.submission_digest, collect.grades[0]!.submission_digest);
    assert.equal(second.grader_tree_digest, collect.grades[0]!.grader_tree_digest);
    // No relaunch: still exactly one run dir, and request.json is byte-identical.
    assert.deepEqual(runIds(summary.trial_dir), runsBefore);
    assert.equal(readFileSync(path.join(summary.trial_dir, "request.json")).equals(requestBefore), true);
  }));

test("regrade under a changed grader writes a distinct report linked to both versions", { timeout: 300_000 }, () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, { fixture: { directives: PASS_DIRECTIVES } });
    const summary = await runTrial({
      configPath: config,
      slug: CASE,
      trialId: "it-regrade",
      outDir: trials,
      fixtureSourceDir: FIXTURE_SRC,
    });
    assert.equal(summary.grades[0]?.outcome, "pass");

    // A second repo root whose grader differs (inert marker file changes the
    // grader tree digest — the grader version identity changes).
    const altRoot = path.join(dir, "alt-root");
    mkdirSync(path.join(altRoot, "cases"), { recursive: true });
    cpSync(path.join(ROOT, "cases", CASE), path.join(altRoot, "cases", CASE), { recursive: true });
    writeFileSync(path.join(altRoot, "cases", CASE, "grader", "GRADER-REV.txt"), "rev2\n");

    const collect = await collectTrial({ trialDir: summary.trial_dir, root: altRoot });
    assert.equal(collect.grades.length, 2);
    const [first, second] = collect.grades;
    assert.notEqual(second!.grader_tree_digest, first!.grader_tree_digest);
    assert.equal(second!.submission_digest, first!.submission_digest);
    assert.equal(second!.outcome, "pass");
    assert.ok(second!.report_file !== first!.report_file, "each grade writes its own report file");
  }));

test("timeout run keeps a gradeable partial submission", { timeout: 300_000 }, () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, {
      agent_timeout_ms: 4_000,
      fixture: {
        directives: {
          scenario: "timeout",
          reference_dir: REFERENCE,
          write_files: [{ path: "progress.txt", content_base64: Buffer.from("partial\n").toString("base64") }],
        },
      },
    });
    const summary = await runTrial({
      configPath: config,
      slug: CASE,
      trialId: "it-timeout",
      outDir: trials,
      fixtureSourceDir: FIXTURE_SRC,
    });
    const record = loadRecord(summary.trial_dir);
    assert.equal(record.realized?.execution?.timed_out, true);
    assert.equal(record.realized?.execution?.signal, "SIGTERM");
    // The partial workspace still froze and graded through the normal path.
    assert.equal(summary.submission?.status, "frozen");
    assert.equal(summary.grades[0]?.outcome, "pass");
    const submissionDir = path.join(summary.trial_dir, "submission");
    assert.equal(readFileSync(path.join(submissionDir, "progress.txt"), "utf8"), "partial\n");
  }));

test("interrupted trial stays attributable and collect never relaunches", { timeout: 300_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-trial-"));
  try {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, {
      // No agent timeout: the fixture sleeps forever; only the controller
      // abort ends it.
      fixture: { directives: { scenario: "timeout" } },
    });
    const controller = new AbortController();
    const pending = runTrial({
      configPath: config,
      slug: CASE,
      trialId: "it-interrupt",
      outDir: trials,
      fixtureSourceDir: FIXTURE_SRC,
      signal: controller.signal,
    });
    const trialDir = path.join(trials, "it-interrupt");
    // Wait until the record shows execution actually running, then abort.
    const deadline = Date.now() + 120_000;
    for (;;) {
      const record = readJsonFile<TrialRecord>(path.join(trialDir, "trial.json"));
      if (record?.phases["execution"]?.state === "running") break;
      if (Date.now() > deadline) throw new Error("trial never reached execution");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    controller.abort();

    await assert.rejects(pending, (error: unknown) => error instanceof TrialError && error.kind === "interrupted");
    const record = loadRecord(trialDir);
    assert.equal(record.phases["execution"].state, "interrupted");
    assert.equal(record.trial_id, "it-interrupt");
    assert.ok(existsSync(path.join(trialDir, "request.json")), "requested record survives interruption");
    // The error entry attributes the interruption to the phase in flight.
    assert.ok(record.errors.some((e) => e.kind === "interrupted" && e.phase === "execution"));

    // A restarted controller may collect whatever the run left — but never
    // relaunch the agent. Depending on where the kill landed, the run dir may
    // be absent or partial; every outcome must stay honest.
    const runsBefore = runIds(trialDir);
    try {
      const result = await collectTrial({ trialDir, root: ROOT });
      assert.deepEqual(runIds(trialDir), runsBefore, "collect must not create run dirs");
      if (result.submission?.status === "frozen") {
        assert.ok(result.new_grade !== null, "a complete record may still be graded");
      }
    } catch (error) {
      assert.ok(error instanceof TrialError && error.kind === "record_error", `unexpected: ${String(error)}`);
      assert.deepEqual(runIds(trialDir), runsBefore);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a phase failure is attributed to the failing phase in the error record", () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, { fixture: { directives: { scenario: "fail" } } });
    await assert.rejects(
      runTrial({
        configPath: config,
        slug: "no-such-case",
        trialId: "it-phase-attr",
        outDir: trials,
        fixtureSourceDir: FIXTURE_SRC,
      }),
    );
    const record = loadRecord(path.join(trials, "it-phase-attr"));
    assert.equal(record.phases["preparation"].state, "failed");
    assert.ok(record.errors.some((e) => e.phase === "preparation"), JSON.stringify(record.errors));
  }));

test("a second execute on an existing trial directory is refused", { timeout: 300_000 }, () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, { fixture: { directives: { scenario: "fail" } } });
    await runTrial({ configPath: config, slug: CASE, trialId: "it-dup", outDir: trials, fixtureSourceDir: FIXTURE_SRC });
    await assert.rejects(
      runTrial({ configPath: config, slug: CASE, trialId: "it-dup", outDir: trials, fixtureSourceDir: FIXTURE_SRC }),
      (error: unknown) => error instanceof TrialError && error.kind === "usage_error",
    );
  }));

test("the launch gate is the atomic mkdir — a pre-created empty dir is refused before any write", () =>
  withTmp(async (dir) => {
    const trials = path.join(dir, "trials");
    const claimed = path.join(trials, "race-id");
    mkdirSync(claimed, { recursive: true });
    const config = writeConfig(dir, { fixture: { directives: { scenario: "fail" } } });
    await assert.rejects(
      runTrial({ configPath: config, slug: CASE, trialId: "race-id", outDir: trials, fixtureSourceDir: FIXTURE_SRC }),
      (error: unknown) => error instanceof TrialError && error.kind === "usage_error",
    );
    // The loser wrote nothing into the claimed dir — a racing winner would see
    // the same refusal without its record being clobbered.
    assert.deepEqual(readdirSync(claimed), []);
  }));

/** Copies a finished trial dir under a new id and rewrites the records' ids. */
function cloneTrial(src: string, dst: string, newId: string): void {
  cpSync(src, dst, { recursive: true });
  for (const name of ["request.json", "trial.json"]) {
    const file = path.join(dst, name);
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    parsed["trial_id"] = newId;
    writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`);
  }
  // The clone must not look already-graded/frozen where the scenario under
  // test wants collection to do the work.
}

test("collect on fabricated records: missing/mismatched artifacts are incomplete, never graded", { timeout: 300_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-trial-"));
  try {
    const trials = path.join(dir, "trials");
    const config = writeConfig(dir, { fixture: { directives: { scenario: "fail" } } });
    const base = await runTrial({
      configPath: config,
      slug: CASE,
      trialId: "fab-base",
      outDir: trials,
      fixtureSourceDir: FIXTURE_SRC,
    });

    // Variant A: changes.json deleted -> collection incomplete, grading skipped.
    const aDir = path.join(trials, "fab-missing-changes");
    cloneTrial(base.trial_dir, aDir, "fab-missing-changes");
    rmSync(path.join(aDir, "submission"), { recursive: true, force: true });
    const aRecord = loadRecord(aDir);
    aRecord.submission = null;
    aRecord.grades = [];
    const runDirA = path.join(aDir, "project", ".yuurei", "runs", aRecord.realized!.yuurei_run_id!);
    rmSync(path.join(runDirA, "changes.json"));
    writeFileSync(path.join(aDir, "trial.json"), `${JSON.stringify(aRecord, null, 2)}\n`);
    const a = await collectTrial({ trialDir: aDir, root: ROOT });
    assert.equal(a.submission?.status, "incomplete");
    assert.equal(a.new_grade, null);
    assert.match(a.submission?.reason ?? "", /changes\.json/);

    // Variant B: changes.json against a different baseline digest -> rejected.
    const bDir = path.join(trials, "fab-mismatch");
    cloneTrial(base.trial_dir, bDir, "fab-mismatch");
    rmSync(path.join(bDir, "submission"), { recursive: true, force: true });
    const bRecord = loadRecord(bDir);
    bRecord.submission = null;
    bRecord.grades = [];
    const runDirB = path.join(bDir, "project", ".yuurei", "runs", bRecord.realized!.yuurei_run_id!);
    const changes = JSON.parse(readFileSync(path.join(runDirB, "changes.json"), "utf8")) as Record<string, unknown>;
    changes["baseline_digest"] = "sha256:" + "0".repeat(64);
    writeFileSync(path.join(runDirB, "changes.json"), `${JSON.stringify(changes)}\n`);
    writeFileSync(path.join(bDir, "trial.json"), `${JSON.stringify(bRecord, null, 2)}\n`);
    const b = await collectTrial({ trialDir: bDir, root: ROOT });
    assert.equal(b.submission?.status, "incomplete");
    assert.match(b.submission?.reason ?? "", /different baseline/);

    // Variant C: uncorrelated run dir with a malformed trace -> explicit error.
    const cDir = path.join(trials, "fab-bad-trace");
    cloneTrial(base.trial_dir, cDir, "fab-bad-trace");
    const cRecord = loadRecord(cDir);
    const runDirC = path.join(cDir, "project", ".yuurei", "runs", cRecord.realized!.yuurei_run_id!);
    cRecord.realized = null;
    writeFileSync(path.join(cDir, "trial.json"), `${JSON.stringify(cRecord, null, 2)}\n`);
    writeFileSync(path.join(runDirC, "trace.json"), "{not json\n");
    await assert.rejects(collectTrial({ trialDir: cDir, root: ROOT }), (error: unknown) =>
      error instanceof TrialError && error.kind === "record_error",
    );

    // Variant D: two uncorrelated run dirs -> ambiguous, never inferred.
    const dDir = path.join(trials, "fab-ambiguous");
    cloneTrial(base.trial_dir, dDir, "fab-ambiguous");
    const dRecord = loadRecord(dDir);
    const runDirD = path.join(dDir, "project", ".yuurei", "runs", dRecord.realized!.yuurei_run_id!);
    cpSync(runDirD, `${runDirD}-other`, { recursive: true });
    dRecord.realized = null;
    writeFileSync(path.join(dDir, "trial.json"), `${JSON.stringify(dRecord, null, 2)}\n`);
    await assert.rejects(collectTrial({ trialDir: dDir, root: ROOT }), (error: unknown) =>
      error instanceof TrialError && error.kind === "record_error" && /ambiguous/.test(error.message),
    );

    // Variant E: uncorrelated but complete run dir -> a restarted controller
    // collects, freezes, and grades it (never a relaunch).
    const eDir = path.join(trials, "fab-resume");
    cloneTrial(base.trial_dir, eDir, "fab-resume");
    rmSync(path.join(eDir, "submission"), { recursive: true, force: true });
    rmSync(path.join(eDir, "grades"), { recursive: true, force: true });
    mkdirSync(path.join(eDir, "grades"), { recursive: true });
    const eRecord = loadRecord(eDir);
    eRecord.realized = null;
    eRecord.submission = null;
    eRecord.grades = [];
    writeFileSync(path.join(eDir, "trial.json"), `${JSON.stringify(eRecord, null, 2)}\n`);
    const runsBefore = runIds(eDir);
    const e = await collectTrial({ trialDir: eDir, root: ROOT });
    assert.equal(e.submission?.status, "frozen");
    assert.equal(e.new_grade?.outcome, "fail");
    assert.equal(loadRecord(eDir).realized?.yuurei_run_id, runsBefore[0]);
    assert.deepEqual(runIds(eDir), runsBefore);
    // Grade artifacts are namespaced by the opaque trial label — two trials
    // grading the same case concurrently never share a scratch path.
    assert.ok(
      e.new_grade!.report_file.includes(loadRecord(eDir).label),
      "grade report/scratch must carry the trial label",
    );

    // Variant F: the record correlates a run whose dir was deleted — a broken
    // record, not an absent submission; collect must fail closed.
    const fDir = path.join(trials, "fab-lost-run");
    cloneTrial(base.trial_dir, fDir, "fab-lost-run");
    const fRecord = loadRecord(fDir);
    rmSync(path.join(fDir, "project", ".yuurei", "runs", fRecord.realized!.yuurei_run_id!), {
      recursive: true,
      force: true,
    });
    await assert.rejects(collectTrial({ trialDir: fDir, root: ROOT }), (error: unknown) =>
      error instanceof TrialError && error.kind === "record_error" && /missing/.test(error.message),
    );

    // Variant G: the recorded collect_timeout_ms is already spent — grading is
    // skipped with an honest failed phase, never run unbounded.
    const gDir = path.join(trials, "fab-deadline");
    cloneTrial(base.trial_dir, gDir, "fab-deadline");
    const gRequestPath = path.join(gDir, "request.json");
    const gRequest = JSON.parse(readFileSync(gRequestPath, "utf8")) as RequestedTrial;
    gRequest.limits.collect_timeout_ms = 0;
    writeFileSync(gRequestPath, `${JSON.stringify(gRequest, null, 2)}\n`);
    const g = await collectTrial({ trialDir: gDir, root: ROOT });
    assert.equal(g.new_grade, null);
    const gRecord = loadRecord(gDir);
    assert.equal(gRecord.phases.grading.state, "failed");
    assert.match(gRecord.phases.grading.detail ?? "", /deadline/i);
    assert.ok(gRecord.errors.some((entry) => /deadline/.test(entry.message)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
