import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ExperimentError, validateExperimentConfig, type ExperimentArm, type ExperimentConfig } from "./experiment.js";
import { validateTrialConfig } from "./trial-config.js";
import { readJsonFile } from "./yuurei.js";
import {
  buildSmokeReport,
  classifySmoke,
  compareGradings,
  deriveSmokeTrialConfig,
  listSmokeAttempts,
  nextSmokeAttempt,
  parseSmokeTrialId,
  planSmokeLaunch,
  SMOKE_MAX_ATTEMPTS,
  smokeTrialId,
  SmokeRecordError,
  type SmokeAttribution,
} from "./smoke.js";
import type { GradeEntry, PhaseName, PhaseState, RequestedTrial, TrialRecord } from "./trial.js";

function withTmp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-smoke-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ARM_B: ExperimentArm = {
  id: "frontier-b",
  runtime: "codex",
  provider_endpoint: "https://api.openai.com",
  model: "gpt-5.1-codex",
  reasoning: null,
  token_limits: null,
  permissions: null,
  network: "host",
  clean_session: true,
  forward_env: [],
  credential_bridge: "codex-auth-file",
  notes: null,
};

const CONFIG: ExperimentConfig = {
  schema_version: 1,
  name: "pilot-24",
  cases: ["completed-run-adoption", "durable-review-state"],
  repetitions: 3,
  concurrency: 1,
  retries: 0,
  agent_timeout_ms: 1_800_000,
  collect_timeout_ms: 900_000,
  expected_slots: 6,
  npm_cache: "ambient",
  isolation: "level1",
  yuurei_version: "1.3.0",
  retention: { dir: "out/experiments/pilot-24", required_free_bytes: 1 },
  configurations: [ARM_B],
};

function writeExperimentConfig(dir: string): string {
  const file = path.join(dir, "exp.json");
  const result = validateExperimentConfig(CONFIG, file);
  assert.equal(result.ok, true, result.errors.join(";"));
  writeFileSync(file, `${JSON.stringify(CONFIG, null, 2)}\n`);
  return file;
}

function phases(state: Partial<Record<PhaseName, PhaseState["state"]>>): TrialRecord["phases"] {
  const out = {} as TrialRecord["phases"];
  for (const name of ["preparation", "execution", "submission", "grading", "finalization"] as PhaseName[]) {
    out[name] = { state: state[name] ?? "done", started_at: null, elapsed_ms: null, detail: null };
  }
  return out;
}

function record(overrides: Partial<TrialRecord> = {}): TrialRecord {
  return {
    schema_version: 1,
    trial_id: "smoke-completed-run-adoption-frontier-b-a1",
    label: "trial-deadbeef",
    case: "completed-run-adoption",
    created_at: "2026-10-30T00:00:00Z",
    phases: phases({}),
    realized: null,
    submission: { status: "frozen", dir: "submission", files: 5, digest: "sha256:sub", reason: null, frozen_at: null },
    usage: null,
    cost: null,
    transcript: { truncated_paths: [], result_recorded: true },
    diagnostics: [],
    grades: [],
    errors: [],
    isolation_residual_visibility: "level0/level1 note",
    ...overrides,
  };
}

function grade(seq: number, outcome: string, invariants: { id: string; passed: boolean }[]): GradeEntry {
  return {
    seq,
    graded_at: "2026-10-30T01:00:00Z",
    outcome,
    report_file: `grades/report-${seq}.json`,
    grader_tree_digest: "sha256:grader",
    submission_digest: "sha256:sub",
    invariants,
    reasons: [],
    duration_ms: 100,
  };
}

test("deriveSmokeTrialConfig maps arm fields and passes trial validation", () => {
  const derived = deriveSmokeTrialConfig(CONFIG, ARM_B);
  const result = validateTrialConfig(derived, "derived");
  assert.equal(result.ok, true, result.errors.join(";"));
  assert.equal(derived.runtime, "codex");
  assert.equal(derived.profile, "smoke-frontier-b");
  assert.equal(derived.model, "gpt-5.1-codex");
  assert.equal(derived.isolation, "level1");
  assert.equal(derived.agent_timeout_ms, 1_800_000);
  assert.equal(derived.credential_bridge, "codex-auth-file");
  assert.equal(derived.fixture, undefined, "a smoke never runs the fixture runtime");
});

test("smoke attempt ids round-trip through the configured arms", () => {
  const id = smokeTrialId("completed-run-adoption", "frontier-b", 1);
  assert.equal(id, "smoke-completed-run-adoption-frontier-b-a1");
  const parsed = parseSmokeTrialId(id, CONFIG);
  assert.deepEqual(parsed, { caseSlug: "completed-run-adoption", armId: "frontier-b", attempt: 1 });
  assert.equal(parseSmokeTrialId("pilot-24-x", CONFIG), null);
  assert.equal(parseSmokeTrialId("smoke-unknown-case-frontier-b-a1", CONFIG), null);
});

test("nextSmokeAttempt counts recorded attempts and caps at the issue budget", () =>
  withTmp((dir) => {
    assert.equal(nextSmokeAttempt(dir), 1);
    mkdirSync(path.join(dir, "smoke-completed-run-adoption-frontier-b-a1"));
    assert.deepEqual(listSmokeAttempts(dir).map((a) => a.attempt), [1]);
    assert.equal(nextSmokeAttempt(dir), 2);
    mkdirSync(path.join(dir, "smoke-completed-run-adoption-frontier-b-a2"));
    assert.equal(nextSmokeAttempt(dir), 3);
    mkdirSync(path.join(dir, "smoke-completed-run-adoption-frontier-b-a3"));
    assert.throws(() => nextSmokeAttempt(dir), /budget exhausted/);
    assert.equal(SMOKE_MAX_ATTEMPTS, 3, "original + two diagnostic retries");
  }));

test("listSmokeAttempts counts attribution sidecars even when the trial dir is gone", () =>
  withTmp((dir) => {
    // A dropped trial directory leaves its plan-time sidecar behind —
    // the attempt must still count so the id is never reused.
    mkdirSync(path.join(dir, "smoke-completed-run-adoption-frontier-b-a1"));
    writeFileSync(
      path.join(dir, "smoke-completed-run-adoption-frontier-b-a2.attribution.json"),
      '{"schema_version":1}\n',
    );
    assert.deepEqual(
      listSmokeAttempts(dir).map((a) => a.trial_id),
      ["smoke-completed-run-adoption-frontier-b-a1", "smoke-completed-run-adoption-frontier-b-a2"],
    );
    assert.equal(nextSmokeAttempt(dir), 3);
  }));

test("classifySmoke separates environment, capture, grader, and model outcomes", () => {
  const graded = record({ grades: [grade(1, "pass", [])] });
  const classified = classifySmoke(graded);
  assert.equal(classified.result_class, "model");
  assert.equal(classified.blocks_pilot, false);

  // A model-side failure verdict is still "model" — never an infra failure.
  assert.equal(classifySmoke(record({ grades: [grade(1, "fail", [])] })).result_class, "model");
  // agent_error is the agent run failing — infrastructure, not a verdict.
  const agentError = classifySmoke(record({ grades: [grade(1, "agent_error", [])] }));
  assert.equal(agentError.result_class, "environment");
  assert.equal(agentError.blocks_pilot, true);

  const envFail = classifySmoke(
    record({ phases: phases({ execution: "failed", submission: "skipped", grading: "skipped", finalization: "skipped" }), submission: null }),
  );
  assert.equal(envFail.result_class, "environment");
  assert.equal(envFail.blocks_pilot, true);

  const captureFail = classifySmoke(
    record({
      phases: phases({ submission: "failed", grading: "skipped" }),
      submission: { status: "incomplete", dir: null, files: 0, digest: null, reason: "no changes.json", frozen_at: null },
    }),
  );
  assert.equal(captureFail.result_class, "capture");

  const graderFail = classifySmoke(
    record({ phases: phases({ grading: "failed" }) }),
  );
  assert.equal(graderFail.result_class, "grader");

  const interrupted = classifySmoke(
    record({ phases: phases({ execution: "interrupted", submission: "skipped", grading: "skipped" }), submission: null }),
  );
  assert.equal(interrupted.result_class, "interrupted");
  assert.equal(interrupted.blocks_pilot, true);
});

test("classifySmoke attributes error outcomes to infrastructure, not the model", () => {
  // A GradeEntry carrying grader_error is a grader failure, not a verdict.
  const graderError = classifySmoke(record({ grades: [grade(1, "grader_error", [])] }));
  assert.equal(graderError.result_class, "grader");
  assert.equal(graderError.blocks_pilot, true);

  const envError = classifySmoke(record({ grades: [grade(1, "environment_error", [])] }));
  assert.equal(envError.result_class, "environment");
  assert.equal(envError.blocks_pilot, true);

  // A failed link outranks even a recorded verdict — a collect-time replay
  // failure after a passing launch is still a grader failure.
  const replayBroke = classifySmoke(
    record({ phases: phases({ grading: "failed" }), grades: [grade(1, "pass", [])] }),
  );
  assert.equal(replayBroke.result_class, "grader");
  assert.equal(replayBroke.blocks_pilot, true);

  // An infra error earlier in the ledger is not hidden by a later verdict.
  const buried = classifySmoke(
    record({ grades: [grade(1, "environment_error", []), grade(2, "pass", [])] }),
  );
  assert.equal(buried.result_class, "environment");
  assert.equal(buried.blocks_pilot, true);
  assert.match(buried.detail, /despite a later pass/);

  // An outcome the taxonomy does not attribute to the model fails closed.
  const unknown = classifySmoke(record({ grades: [grade(1, "quota_exceeded", [])] }));
  assert.equal(unknown.result_class, "grader");
  assert.equal(unknown.blocks_pilot, true);

  // A prototype-named outcome is unrecognized, not an inherited map entry.
  const prototype = classifySmoke(record({ grades: [grade(1, "constructor", [])] }));
  assert.equal(prototype.result_class, "grader");
  assert.equal(prototype.blocks_pilot, true);
});

test("compareGradings reports replay agreement per invariant", () => {
  const inv = [
    { id: "INV-1", passed: true },
    { id: "INV-2", passed: false },
  ];
  const single = compareGradings([grade(1, "pass", inv)]);
  assert.equal(single.gradings, 1);
  assert.equal(single.outcome_identical, null);

  const same = compareGradings([grade(1, "pass", inv), grade(2, "pass", inv)]);
  assert.equal(same.outcome_identical, true);
  assert.equal(same.invariants_identical, true);
  assert.equal(same.submission_digest_identical, true);

  const drift = compareGradings([
    grade(1, "pass", inv),
    { ...grade(2, "fail", [{ id: "INV-1", passed: true }, { id: "INV-2", passed: true }]), submission_digest: "sha256:sub" },
  ]);
  assert.equal(drift.outcome_identical, false);
  assert.equal(drift.invariants_identical, false);
  assert.deepEqual(drift.invariant_diffs, [{ id: "INV-2", first: false, last: true }]);

  // A dropped or added invariant is a diff — absence is not "identical".
  const dropped = compareGradings([grade(1, "pass", inv), grade(2, "pass", [{ id: "INV-1", passed: true }])]);
  assert.equal(dropped.invariants_identical, false);
  assert.deepEqual(dropped.invariant_diffs, [{ id: "INV-2", first: false, last: null }]);
  const added = compareGradings([grade(1, "pass", [{ id: "INV-1", passed: true }]), grade(2, "pass", inv)]);
  assert.equal(added.invariants_identical, false);
  assert.deepEqual(added.invariant_diffs, [{ id: "INV-2", first: null, last: false }]);
});

function writeTrial(dir: string, overrides: Partial<TrialRecord> = {}): string {
  const trialDir = path.join(dir, "trials", "smoke-completed-run-adoption-frontier-b-a1");
  mkdirSync(trialDir, { recursive: true });
  const request: RequestedTrial = {
    schema_version: 1,
    trial_id: "smoke-completed-run-adoption-frontier-b-a1",
    recorded_at: "2026-10-30T00:00:00Z",
    case: {
      slug: "completed-run-adoption",
      eval_head: "abc123",
      eval_dirty: false,
      case_tree_digest: "sha256:case",
      grader_tree_digest: "sha256:grader",
      task_sha256: "sha256:task",
      task_bytes: 100,
    },
    seed: { commit: "seedcommit", files_digest: "sha256:seed", file_count: 10 },
    config_digest: "sha256:cfg",
    config_path: `${dir}/derived.trial.config.json`,
    runtime: {
      kind: "codex",
      profile: "smoke-frontier-b",
      requested_model: "gpt-5.1-codex",
      forward_env: [],
      credential_bridge: "codex-auth-file",
      fixture: false,
    },
    versions: { node: "v24", npm: "11", yuurei: "1.3.0", runtime_cli: "codex-cli 0.165.0" },
    limits: { agent_timeout_ms: 1_800_000, collect_timeout_ms: 900_000, isolation: "level1" },
    install: { npm_cache: null },
    task_delivery: { file: "project/.yuurei/tasks/trial.md", sha256: "sha256:task", bytes: 100, wrapper: "verbatim" },
  };
  const rec = record(overrides);
  writeFileSync(path.join(trialDir, "request.json"), `${JSON.stringify(request)}\n`);
  writeFileSync(path.join(trialDir, "trial.json"), `${JSON.stringify(rec)}\n`);
  return trialDir;
}

test("buildSmokeReport emits an attributable sanitized record", () =>
  withTmp((dir) => {
    const configPath = writeExperimentConfig(dir);
    const trialDir = writeTrial(dir, {
      grades: [grade(1, "pass", [{ id: "INV-1", passed: true }]), grade(2, "pass", [{ id: "INV-1", passed: true }])],
      diagnostics: [
        `no run directory was created under ${dir}/runs`,
        "grader stderr mentions /usr/local/bin/node and https://api.openai.com/v1 and grades/report-1.json",
        "trace at file:///Users/ci/.codex/auth.json and C:\\Users\\ci\\work",
        "ms edge cases: C:/Windows/system32 and \\\\srv\\share\\out",
      ],
      errors: [{ phase: "execution", kind: "launch_error", message: `spawn failed in ${dir}/cell`, at: "t" }],
    });

    const report = buildSmokeReport({ trialDir, configPath, root: dir });
    assert.equal(report.arm, "frontier-b");
    assert.equal(report.attempt, 1);
    assert.equal(report.attribution.arm_digest.startsWith("sha256:"), true);
    assert.equal(report.attribution.arm_digest_source, "recomputed");
    assert.equal(report.attribution.arm_config_drifted, false);
    assert.equal(report.runtime.credential_bridge, "codex-auth-file");
    assert.equal(report.replay.outcome_identical, true);
    assert.equal(report.classification.result_class, "model");
    // Sanitized: no absolute host path may survive into the report.
    const serialized = JSON.stringify(report);
    assert.equal(serialized.includes(dir), false);
    assert.equal(serialized.includes(`${dir}/runs`), false);
    assert.equal(report.diagnostics[0], "no run directory was created under <repo>/runs");
    // Absolute paths outside the named roots are masked by the fallback —
    // while relative paths and URLs are left readable.
    assert.equal(
      report.diagnostics[1],
      "grader stderr mentions <path> and https://api.openai.com/v1 and grades/report-1.json",
    );
    // file:// URLs and drive-letter paths are host-identifying too.
    assert.equal(report.diagnostics[2], "trace at <file-url> and <path>");
    assert.equal(report.diagnostics[3], "ms edge cases: <path> and <path>");
    assert.equal(serialized.includes("auth.json"), false);
  }));

test("buildSmokeReport prefers the plan-time attribution and flags drift", () =>
  withTmp((dir) => {
    const configPath = writeExperimentConfig(dir);
    const trialDir = writeTrial(dir, record({ grades: [grade(1, "pass", [])] }));
    writeFileSync(
      path.join(path.dirname(trialDir), "smoke-completed-run-adoption-frontier-b-a1.attribution.json"),
      `${JSON.stringify({
        schema_version: 1,
        arm_id: "frontier-b",
        arm_digest: "sha256:pinned-at-plan-time",
        experiment: "pilot-24",
        experiment_config_digest: "sha256:exp-cfg",
        derived_config: "frontier-b.trial.config.json",
        written_at: "2026-10-30T00:00:00Z",
      })}\n`,
    );

    const report = buildSmokeReport({ trialDir, configPath, root: dir });
    // The recorded digest wins over the recomputed one — and the mismatch
    // is surfaced, not silently reconciled.
    assert.equal(report.attribution.arm_digest, "sha256:pinned-at-plan-time");
    assert.equal(report.attribution.arm_digest_source, "recorded");
    assert.equal(report.attribution.arm_config_drifted, true);
    assert.equal(report.attribution.experiment_config_digest, "sha256:exp-cfg");
    assert.equal(report.attribution.experiment_config_drifted, true);
  }));

test("planSmokeLaunch writes a per-attempt attribution sidecar", () =>
  withTmp((dir) => {
    const configPath = writeExperimentConfig(dir);
    const plan = planSmokeLaunch({ configPath, armId: "frontier-b", caseSlug: "completed-run-adoption", root: dir });
    assert.equal(plan.trial_id, "smoke-completed-run-adoption-frontier-b-a1");
    const sidecar = readJsonFile<SmokeAttribution>(
      path.join(dir, "out/experiments/pilot-24/smoke", "smoke-completed-run-adoption-frontier-b-a1.attribution.json"),
    );
    assert.equal(sidecar?.arm_id, "frontier-b");
    assert.equal(sidecar?.arm_digest.startsWith("sha256:"), true);
    assert.equal(sidecar?.experiment_config_digest.startsWith("sha256:"), true);

    // The just-allocated attempt is not reported as its own prior attempt.
    assert.deepEqual(plan.prior_attempts, []);
    const second = planSmokeLaunch({ configPath, armId: "frontier-b", caseSlug: "completed-run-adoption", root: dir });
    assert.equal(second.trial_id, "smoke-completed-run-adoption-frontier-b-a2");
    assert.deepEqual(
      second.prior_attempts.map((a) => a.trial_id),
      ["smoke-completed-run-adoption-frontier-b-a1"],
    );
  }));

test("planSmokeLaunch rejects identifiers that would escape the trials root", () =>
  withTmp((dir) => {
    const cfg = {
      ...CONFIG,
      cases: ["completed-run-adoption", "durable-review-state", "../../evil"],
      expected_slots: 9,
    };
    const configPath = path.join(dir, "exp-traversal.json");
    const result = validateExperimentConfig(cfg, configPath);
    assert.equal(result.ok, true, result.errors.join(";"));
    writeFileSync(configPath, `${JSON.stringify(cfg)}\n`);
    assert.throws(
      () => planSmokeLaunch({ configPath, armId: "frontier-b", caseSlug: "../../evil", root: dir }),
      (error: unknown) =>
        error instanceof ExperimentError && error.kind === "usage_error" && /not a valid trial id/.test(error.message),
    );
  }));

test("buildSmokeReport rejects a non-smoke trial id", () =>
  withTmp((dir) => {
    const configPath = writeExperimentConfig(dir);
    const trialDir = path.join(dir, "trials", "ordinary-trial");
    mkdirSync(trialDir, { recursive: true });
    writeFileSync(
      path.join(trialDir, "request.json"),
      `${JSON.stringify({ schema_version: 1, trial_id: "ordinary-trial", case: { slug: "x" }, runtime: {}, seed: {}, versions: {}, limits: {}, install: {}, task_delivery: {} })}\n`,
    );
    writeFileSync(
      path.join(trialDir, "trial.json"),
      `${JSON.stringify(record({ trial_id: "ordinary-trial" }))}\n`,
    );
    assert.throws(() => buildSmokeReport({ trialDir, configPath }), /not a smoke id/);
  }));

test("buildSmokeReport reports malformed record files as a record error, not TypeError", () =>
  withTmp((dir) => {
    const configPath = writeExperimentConfig(dir);
    const trialDir = writeTrial(dir, record());
    // A schema-1 trial.json whose phases/grades never materialized.
    writeFileSync(
      path.join(trialDir, "trial.json"),
      `${JSON.stringify({ schema_version: 1, trial_id: "smoke-completed-run-adoption-frontier-b-a1", case: "completed-run-adoption" })}\n`,
    );
    assert.throws(
      () => buildSmokeReport({ trialDir, configPath }),
      (error: unknown) =>
        error instanceof SmokeRecordError && /malformed/.test(error.message),
    );
    // JSON null is a malformed request, not a crash.
    writeFileSync(path.join(trialDir, "request.json"), "null\n");
    assert.throws(
      () => buildSmokeReport({ trialDir, configPath }),
      (error: unknown) => error instanceof SmokeRecordError,
    );

    // A ledger entry that lost its shape is malformed, not a TypeError.
    const trialDir2 = writeTrial(dir, record());
    writeFileSync(
      path.join(trialDir2, "trial.json"),
      `${JSON.stringify({
        schema_version: 1,
        trial_id: "smoke-completed-run-adoption-frontier-b-a1",
        case: "completed-run-adoption",
        phases: {},
        submission: null,
        grades: [null],
      })}\n`,
    );
    assert.throws(
      () => buildSmokeReport({ trialDir: trialDir2, configPath }),
      (error: unknown) => error instanceof SmokeRecordError,
    );

    // A record that never wrote `submission` at all is malformed too.
    writeFileSync(
      path.join(trialDir2, "trial.json"),
      `${JSON.stringify({
        schema_version: 1,
        trial_id: "smoke-completed-run-adoption-frontier-b-a1",
        case: "completed-run-adoption",
        phases: {},
        grades: [],
      })}\n`,
    );
    assert.throws(
      () => buildSmokeReport({ trialDir: trialDir2, configPath }),
      (error: unknown) => error instanceof SmokeRecordError,
    );

    // A null invariant element inside an otherwise valid grade is malformed.
    writeFileSync(
      path.join(trialDir2, "trial.json"),
      `${JSON.stringify({
        schema_version: 1,
        trial_id: "smoke-completed-run-adoption-frontier-b-a1",
        case: "completed-run-adoption",
        phases: {},
        submission: null,
        grades: [{ seq: 1, outcome: "pass", invariants: [null] }],
      })}\n`,
    );
    assert.throws(
      () => buildSmokeReport({ trialDir: trialDir2, configPath }),
      (error: unknown) => error instanceof SmokeRecordError,
    );
  }));
