import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { repoRoot } from "../../scripts/lib/paths.js";
import {
  batchJournalPath,
  batchTrialId,
  batchTrialsRoot,
  buildBatchExport,
  executeBatch,
  renderBatchReport,
} from "./batch.js";
import { generatePlan, loadExperimentConfig, type ExperimentPreflight } from "./experiment.js";
import { appendJournal, readJournal } from "./journal.js";
import type { GradeEntry, TrialRecord } from "./trial.js";

const ROOT = repoRoot();
const CASE = "completed-run-adoption";
const NAME = "batch-fixture";
const MODEL = "m-1";

function configValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 1,
    name: NAME,
    cases: [CASE],
    repetitions: 2,
    concurrency: 1,
    retries: 0,
    agent_timeout_ms: 1_800_000,
    collect_timeout_ms: 900_000,
    expected_slots: 2,
    npm_cache: "ambient",
    isolation: "level1",
    yuurei_version: "1.3.0",
    retention: { dir: `out/experiments/${NAME}`, required_free_bytes: 1 },
    configurations: [
      {
        id: "frontier-x",
        runtime: "codex",
        provider_endpoint: "https://api.openai.com",
        model: MODEL,
        reasoning: { effort: null, notes: "default" },
        token_limits: { max_output_tokens: null, notes: "default" },
        permissions: { policy: "cell-workspace-write", tools: null, notes: "cell" },
        network: "host",
        clean_session: true,
        forward_env: [],
        credential_bridge: null,
      },
    ],
    ...overrides,
  };
}

function fixtureRoot(overrides: Record<string, unknown> = {}): { root: string; configPath: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "batch-fixture-"));
  symlinkSync(path.join(ROOT, "cases"), path.join(root, "cases"), "dir");
  mkdirSync(path.join(root, "experiments"), { recursive: true });
  const configPath = path.join(root, "experiments", `${NAME}.config.json`);
  writeFileSync(configPath, `${JSON.stringify(configValue(overrides))}\n`);
  const loaded = loadExperimentConfig(configPath);
  const plan = generatePlan(loaded.config, loaded.digest, root);
  writeFileSync(path.join(root, "experiments", `${NAME}.plan.json`), `${JSON.stringify(plan)}\n`);
  return { root, configPath };
}

function readyPreflight(ready = true): ExperimentPreflight {
  return {
    valid: ready,
    name: NAME,
    config_errors: [],
    yuurei_version: "yuurei/1.3.0 test node-v0",
    yuurei_pin_ok: true,
    cases: [{ slug: CASE, ok: true, problems: [] }],
    npm_cache: "ambient",
    npm_cache_ok: true,
    retention_dir: `out/experiments/${NAME}`,
    retention_writable: true,
    required_free_bytes: 1,
    free_bytes: 10_000_000_000,
    capacity_ok: true,
    arms: [
      {
        id: "frontier-x",
        runtime: "codex",
        model: MODEL,
        installed: ready,
        version: "0.1.0",
        version_supported: ready,
        authenticated: ready,
        credential_bridge: null,
        auth_method: "env",
        auth_file_present: null,
        auth_effective: ready,
        ready,
        detail: ready ? "ready" : "not installed",
      },
    ],
    no_model_calls: true,
  };
}

function grade(
  seq: number,
  outcome: string,
  failed: string[] = [],
): GradeEntry {
  return {
    seq,
    graded_at: "2026-01-01T00:00:00Z",
    outcome,
    report_file: `grades/grade-${seq}.json`,
    grader_tree_digest: "sha256:grader",
    submission_digest: "sha256:submission",
    invariants: [
      { id: "INV-1", passed: !failed.includes("INV-1") },
      { id: "INV-2", passed: !failed.includes("INV-2") },
    ],
    reasons: [],
    duration_ms: 10,
  };
}

function writeTrial(
  outDir: string,
  trialId: string,
  options: {
    slug?: string;
    grades?: GradeEntry[];
    phases?: TrialRecord["phases"];
    submissionStatus?: "frozen" | "incomplete" | "absent";
    errors?: TrialRecord["errors"];
    timedOut?: boolean;
  } = {},
): string {
  const dir = path.join(outDir, trialId);
  mkdirSync(path.join(dir, "grades"), { recursive: true });
  const gradeEntries = options.grades ?? [grade(1, "pass")];
  for (const g of gradeEntries) {
    writeFileSync(
      path.join(dir, g.report_file),
      `${JSON.stringify({
        schema_version: 1,
        case_id: options.slug ?? CASE,
        outcome: g.outcome,
        invariants: g.invariants.map((i) => ({ id: i.id, description: `${i.id} description`, passed: i.passed })),
      })}\n`,
    );
  }
  const request = {
    schema_version: 1,
    trial_id: trialId,
    recorded_at: "2026-01-01T00:00:00Z",
    case: { slug: options.slug ?? CASE, case_tree_digest: "sha256:case", grader_tree_digest: "sha256:grader" },
    runtime: {
      kind: "codex",
      profile: "batch-frontier-x",
      requested_model: MODEL,
      forward_env: [],
      credential_bridge: null,
      fixture: false,
    },
    versions: { node: "v24", npm: "11", yuurei: "yuurei/1.3.0", runtime_cli: "codex 0.1.0" },
    limits: { agent_timeout_ms: 1_800_000, collect_timeout_ms: 900_000, isolation: "level1" },
  };
  const phases =
    options.phases ??
    ({
      preparation: { state: "done", started_at: null, elapsed_ms: 1, detail: null },
      execution: { state: "done", started_at: null, elapsed_ms: 2, detail: null },
      submission: { state: "done", started_at: null, elapsed_ms: 3, detail: null },
      grading: { state: "done", started_at: null, elapsed_ms: 4, detail: null },
      finalization: { state: "done", started_at: null, elapsed_ms: 5, detail: null },
    } as TrialRecord["phases"]);
  const status = options.submissionStatus ?? "frozen";
  const record = {
    schema_version: 1,
    trial_id: trialId,
    label: `trial-${trialId.slice(-12)}`,
    case: options.slug ?? CASE,
    created_at: "2026-01-01T00:00:00Z",
    phases,
    realized: {
      yuurei_run_id: "run-1",
      started_at: "2026-01-01T00:00:00Z",
      finished_at: "2026-01-01T00:01:00Z",
      execution: { exit_code: 0, signal: null, duration_ms: 60_000, timed_out: options.timedOut ?? false },
      model: { requested: MODEL, resolved: null, resolved_reason: "unobserved", fallback: false },
      runtime: { id: "codex", version: "0.1.0" },
      profile: { name: "batch-frontier-x", digest: "sha256:profile" },
      task_digest: "sha256:task",
      seed_head: "abc123",
      baseline_materialized_digest: "sha256:baseline",
      isolation: { strategy: "level1", verified: true },
      cli_exit: 0,
    },
    submission: {
      status,
      dir: status === "frozen" ? "submission" : null,
      files: status === "frozen" ? 3 : 0,
      digest: status === "frozen" ? "sha256:submission" : null,
      reason: status === "frozen" ? null : "incomplete",
      frozen_at: status === "frozen" ? "2026-01-01T00:00:00Z" : null,
    },
    usage: {
      observed: true,
      input_tokens: 1000,
      output_tokens: 100,
      cache_write_input_tokens: 0,
      cache_read_input_tokens: 0,
      reasoning_output_tokens: 0,
      dropped_aliases: [],
      unmapped: {},
    },
    cost: { kind: "absent", amount: null, currency: null, source: null, estimate: null },
    transcript: { truncated_paths: [], result_recorded: true },
    diagnostics: [],
    grades: gradeEntries,
    errors: options.errors ?? [],
    isolation_residual_visibility: "level1 isolates config/env only",
  };
  writeFileSync(path.join(dir, "request.json"), `${JSON.stringify(request)}\n`);
  writeFileSync(path.join(dir, "trial.json"), `${JSON.stringify(record)}\n`);
  writeFileSync(path.join(dir, "evidence-manifest.json"), `${JSON.stringify({ schema_version: 1, files: {} })}\n`);
  return dir;
}

test("executeBatch launches every never-started slot, journals bindings and grades", async (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const launched: string[] = [];
  const result = await executeBatch({
    configPath,
    root,
    preflightFn: () => readyPreflight(true),
    runFn: async (options) => {
      launched.push(options.trialId);
      const dir = writeTrial(options.outDir as string, options.trialId);
      const record = JSON.parse(readFileSync(path.join(dir, "trial.json"), "utf8")) as TrialRecord;
      return {
        trial_id: record.trial_id,
        trial_dir: dir,
        phases: record.phases,
        submission: record.submission,
        grades: record.grades,
        errors: record.errors,
      };
    },
    freeBytesFn: () => 10_000_000_000,
  });
  assert.equal(result.launched.length, 2);
  assert.deepEqual(launched.sort(), [
    `${NAME}-${CASE}-frontier-x-r1`,
    `${NAME}-${CASE}-frontier-x-r2`,
  ]);
  assert.equal(result.unstarted.length, 0);
  const journal = readJournal(batchJournalPath(root, loadExperimentConfig(configPath).config));
  assert.equal(journal.ok, true, journal.errors.join("\n"));
  assert.equal(journal.entries.filter((e) => e.kind === "launched").length, 2);
  assert.equal(journal.entries.filter((e) => e.kind === "submission_recorded").length, 2);
  assert.equal(journal.entries.filter((e) => e.kind === "grade_recorded").length, 2);
  assert.ok(journal.entries.filter((e) => e.kind !== "planned").every((e) => typeof e["slot_id"] === "string"));
});

test("resume reconciles existing trials and never relaunches a bound slot", async (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const trialsRoot = batchTrialsRoot(root, config);
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 2 });
  for (const slot of plan.slots) {
    const id = batchTrialId(NAME, slot);
    appendJournal(journalFile, { kind: "launched", slot_id: slot.slot_id, trial_id: id });
    writeTrial(trialsRoot, id);
  }
  let calls = 0;
  const result = await executeBatch({
    configPath,
    root,
    preflightFn: () => readyPreflight(true),
    runFn: async () => {
      calls += 1;
      throw new Error("must not relaunch a bound trial");
    },
    freeBytesFn: () => 10_000_000_000,
  });
  assert.equal(calls, 0);
  assert.equal(result.launched.length, 0);
  assert.equal(result.reconciled.length, 2);
  assert.equal(result.unstarted.length, 0);
});

test("a partially started trial is finished through collect, never relaunched", async (t) => {
  const { root, configPath } = fixtureRoot({ repetitions: 1, expected_slots: 1 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let collectCalls = 0;
  const result = await executeBatch({
    configPath,
    root,
    preflightFn: () => readyPreflight(true),
    runFn: async (options) => {
      const pending: TrialRecord["phases"] = {
        preparation: { state: "done", started_at: null, elapsed_ms: 1, detail: null },
        execution: { state: "done", started_at: null, elapsed_ms: 2, detail: null },
        submission: { state: "pending", started_at: null, elapsed_ms: null, detail: null },
        grading: { state: "pending", started_at: null, elapsed_ms: null, detail: null },
        finalization: { state: "pending", started_at: null, elapsed_ms: null, detail: null },
      };
      writeTrial(options.outDir as string, options.trialId, { phases: pending, grades: [] });
      throw new Error("controller died after launch");
    },
    collectFn: async (options) => {
      collectCalls += 1;
      writeTrial(path.dirname(options.trialDir), path.basename(options.trialDir));
      return {
        trial_id: path.basename(options.trialDir),
        submission: null,
        new_grade: null,
        grades: [],
      };
    },
    freeBytesFn: () => 10_000_000_000,
  });
  assert.equal(collectCalls, 1);
  assert.equal(result.launched.length, 1);
  const config = loadExperimentConfig(configPath).config;
  const journal = readJournal(batchJournalPath(root, config));
  assert.equal(journal.entries.filter((e) => e.kind === "grade_recorded").length, 1);
  assert.equal(journal.entries.some((e) => e.kind === "invalid_attempt"), false);
});

test("an unready arm records every slot as unstarted with a reason", async (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let launches = 0;
  const result = await executeBatch({
    configPath,
    root,
    preflightFn: () => readyPreflight(false),
    runFn: async () => {
      launches += 1;
      throw new Error("must not launch");
    },
    freeBytesFn: () => 10_000_000_000,
  });
  assert.equal(launches, 0);
  assert.equal(result.unstarted.length, 2);
  const config = loadExperimentConfig(configPath).config;
  const journal = readJournal(batchJournalPath(root, config));
  const unstarted = journal.entries.filter((e) => e.kind === "unstarted");
  assert.equal(unstarted.length, 2);
  assert.ok(unstarted.every((e) => typeof e["reason"] === "string" && e["reason"] !== ""));
});

test("exhausted retention capacity stops before launch and marks the rest unstarted", async (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let launches = 0;
  const result = await executeBatch({
    configPath,
    root,
    preflightFn: () => readyPreflight(true),
    runFn: async () => {
      launches += 1;
      throw new Error("must not launch");
    },
    freeBytesFn: () => 0,
  });
  assert.equal(launches, 0);
  assert.equal(result.unstarted.length, 2);
  assert.match(result.stopped?.reason ?? "", /capacity/);
});

test("export accounts for unstarted slots and judged attempts separately", (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const trialsRoot = batchTrialsRoot(root, config);
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 2 });
  const first = plan.slots[0]!;
  const firstId = batchTrialId(NAME, first);
  appendJournal(journalFile, { kind: "launched", slot_id: first.slot_id, trial_id: firstId });
  writeTrial(trialsRoot, firstId, { grades: [grade(1, "fail", ["INV-2"])] });
  appendJournal(journalFile, {
    kind: "unstarted",
    slot_id: plan.slots[1]!.slot_id,
    reason: "preflight: not installed",
  });

  const exported = buildBatchExport({ configPath, root });
  assert.equal(exported.counts.planned_slots, 2);
  assert.equal(exported.counts.started_slots, 1);
  assert.equal(exported.counts.judged_trials, 1);
  assert.equal(exported.counts.failed, 1);
  assert.equal(exported.counts.passed, 0);
  assert.equal(exported.counts.invalid_trials, 0);
  assert.equal(exported.counts.unstarted_slots, 1);
  assert.equal(exported.reconciliation.consistent, true);
  const started = exported.slots[0]!;
  assert.equal(started.attempts[0]?.requested_configuration_id, "frontier-x");
  assert.equal(started.attempts[0]?.observed_configuration_id, "frontier-x");
  assert.equal(started.attempts[0]?.trial_index, first.order);
  assert.equal(started.attempts[0]?.phases.execution?.state, "done");
  assert.equal(typeof started.attempts[0]?.elapsed_ms, "number");
  assert.equal(started.attempts[0]?.per_invariant.find((i) => i.id === "INV-2")?.passed, false);
  assert.equal(started.attempts[0]?.submission?.complete, true);
  assert.equal(started.attempts[0]?.submission?.digest, "sha256:submission");
  assert.equal(started.attempts[0]?.usage?.input_tokens, 1000);
  assert.equal(started.attempts[0]?.cost?.kind, "absent");
  assert.match(started.attempts[0]?.evidence.trial_dir ?? "", /out\/experiments\/batch-fixture\/trials/);
  assert.equal(exported.slots[1]?.unstarted_reason, "preflight: not installed");
  assert.equal(exported.usage_coverage.observed_trials, 1);
  assert.equal(exported.cost_coverage.absent_trials, 1);
  const md = renderBatchReport(exported);
  assert.match(md, /Unstarted planned slots/);
  assert.match(md, /Absent\/unknown is not zero/);
});

test("invalid attempts are not counted as pass or fail and carry evidence", (t) => {
  const { root, configPath } = fixtureRoot({ repetitions: 1, expected_slots: 1 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const trialsRoot = batchTrialsRoot(root, config);
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 1 });
  const slot = plan.slots[0]!;
  const id = batchTrialId(NAME, slot);
  appendJournal(journalFile, { kind: "launched", slot_id: slot.slot_id, trial_id: id });
  writeTrial(trialsRoot, id, {
    grades: [],
    submissionStatus: "incomplete",
    errors: [{ phase: "submission", kind: "collection_incomplete", message: "incomplete", at: "2026-01-01T00:00:00Z" }],
  });

  const exported = buildBatchExport({ configPath, root });
  assert.equal(exported.counts.judged_trials, 0);
  assert.equal(exported.counts.invalid_trials, 1);
  assert.equal(exported.counts.passed, 0);
  assert.equal(exported.counts.failed, 0);
  assert.equal(exported.cells[0]?.label, "insufficient valid observations");
  assert.equal(exported.slots[0]?.attempts[0]?.invalid_reason?.kind, "collection_incomplete");
  assert.equal(exported.slots[0]?.attempts[0]?.evidence.record !== null, true);
  assert.equal(exported.usage_coverage.input_tokens_total, null);
});

test("a stale plan refuses to execute", async (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const planPath = path.join(root, "experiments", `${NAME}.plan.json`);
  const plan = JSON.parse(readFileSync(planPath, "utf8")) as { plan_digest: string };
  plan.plan_digest = "sha256:stale";
  writeFileSync(planPath, `${JSON.stringify(plan)}\n`);
  await assert.rejects(
    executeBatch({
      configPath,
      root,
      preflightFn: () => readyPreflight(true),
      runFn: async () => {
        throw new Error("must not launch");
      },
    }),
    /stale/,
  );
});
test("replacement attempts stay linked to their slot and are counted separately", (t) => {
  const { root, configPath } = fixtureRoot({ repetitions: 1, expected_slots: 1 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const trialsRoot = batchTrialsRoot(root, config);
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 1 });
  const slot = plan.slots[0]!;
  const firstId = batchTrialId(NAME, slot);
  const extraId = `${firstId}-extra1`;
  appendJournal(journalFile, { kind: "launched", slot_id: slot.slot_id, trial_id: firstId });
  appendJournal(journalFile, { kind: "replacement", slot_id: slot.slot_id, trial_id: extraId, replaces: firstId });
  writeTrial(trialsRoot, firstId, { grades: [grade(1, "fail", ["INV-1"])] });
  writeTrial(trialsRoot, extraId, { grades: [grade(1, "pass")] });

  const exported = buildBatchExport({ configPath, root });
  assert.equal(exported.counts.planned_slots, 1);
  assert.equal(exported.counts.started_slots, 1);
  assert.equal(exported.counts.judged_trials, 2);
  assert.equal(exported.counts.passed, 1);
  assert.equal(exported.counts.failed, 1);
  assert.equal(exported.slots[0]?.attempts.length, 2);
  assert.ok(exported.slots[0]?.attempts.every((attempt) => attempt.slot_id === slot.slot_id));
});


test("a collection failure is journaled as an invalid attempt and does not abort the batch", async (t) => {
  const { root, configPath } = fixtureRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const launched: string[] = [];
  const result = await executeBatch({
    configPath,
    root,
    preflightFn: () => readyPreflight(true),
    runFn: async (options) => {
      launched.push(options.trialId);
      const pending: TrialRecord["phases"] = {
        preparation: { state: "done", started_at: null, elapsed_ms: 1, detail: null },
        execution: { state: "done", started_at: null, elapsed_ms: 2, detail: null },
        submission: { state: "pending", started_at: null, elapsed_ms: null, detail: null },
        grading: { state: "pending", started_at: null, elapsed_ms: null, detail: null },
        finalization: { state: "pending", started_at: null, elapsed_ms: null, detail: null },
      };
      writeTrial(options.outDir as string, options.trialId, { phases: pending, grades: [] });
      throw new Error("controller died after launch");
    },
    collectFn: async () => {
      throw new Error("correlated run directory is missing");
    },
    freeBytesFn: () => 10_000_000_000,
  });

  assert.equal(launched.length, 2, "a failing collection must not abort the remaining slots");
  assert.equal(result.launched.length, 2);
  const config = loadExperimentConfig(configPath).config;
  const journal = readJournal(batchJournalPath(root, config));
  const collectionErrors = journal.entries.filter(
    (entry) => entry.kind === "invalid_attempt" && entry["kind_detail"] === "collection_error",
  );
  assert.equal(collectionErrors.length, 2);
});

test("export marks a launched slot without evidence as an invalid attempt, not unstarted", (t) => {
  const { root, configPath } = fixtureRoot({ repetitions: 1, expected_slots: 1 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  const slot = plan.slots[0]!;
  const trialId = batchTrialId(NAME, slot);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 1 });
  appendJournal(journalFile, { kind: "launched", slot_id: slot.slot_id, trial_id: trialId });
  appendJournal(journalFile, {
    kind: "invalid_attempt",
    slot_id: slot.slot_id,
    trial_id: trialId,
    kind_detail: "record_error",
    reason: "trial directory exists but request.json/trial.json is missing",
  });

  const exported = buildBatchExport({ configPath, root });
  assert.equal(exported.counts.planned_slots, 1);
  assert.equal(exported.counts.started_slots, 1);
  assert.equal(exported.counts.unstarted_slots, 0);
  assert.equal(exported.counts.invalid_trials, 1);
  assert.equal(exported.counts.judged_trials, 0);
  assert.equal(exported.slots[0]?.status, "malformed");
  assert.equal(exported.slots[0]?.unstarted_reason, null);
  assert.equal(exported.slots[0]?.attempts.length, 1);
  assert.equal(exported.slots[0]?.attempts[0]?.trial_id, trialId);
  assert.equal(exported.slots[0]?.attempts[0]?.invalid_reason?.kind, "record_error");
  assert.equal(exported.reconciliation.consistent, true);
  const md = renderBatchReport(exported);
  assert.doesNotMatch(md, /Unstarted planned slots/);
});

test("export uses the newest grade so a regrade can change the reported outcome", (t) => {
  const { root, configPath } = fixtureRoot({ repetitions: 1, expected_slots: 1 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const trialsRoot = batchTrialsRoot(root, config);
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  const slot = plan.slots[0]!;
  const trialId = batchTrialId(NAME, slot);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 1 });
  appendJournal(journalFile, { kind: "launched", slot_id: slot.slot_id, trial_id: trialId });
  writeTrial(trialsRoot, trialId, {
    grades: [grade(1, "grader_error", ["INV-1"]), grade(2, "pass")],
  });

  const exported = buildBatchExport({ configPath, root });
  assert.equal(exported.counts.judged_trials, 1);
  assert.equal(exported.counts.passed, 1);
  assert.equal(exported.counts.failed, 0);
  assert.equal(exported.counts.invalid_trials, 0);
  assert.equal(exported.slots[0]?.status, "judged");
  assert.equal(exported.slots[0]?.attempts[0]?.verdict, "pass");
  assert.equal(exported.slots[0]?.attempts[0]?.invalid_reason, null);
  assert.equal(exported.slots[0]?.attempts[0]?.grades.length, 2);
  assert.ok(exported.slots[0]?.attempts[0]?.per_invariant.every((invariant) => invariant.passed));
  assert.equal(exported.cells[0]?.passed, 1);
  assert.equal(exported.cells[0]?.invariants.find((invariant) => invariant.id === "INV-1")?.passed, 1);
});


test("an explicit replacement launches a new trial id and journals linkage", async (t) => {
  const { root, configPath } = fixtureRoot({ repetitions: 1, expected_slots: 1 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadExperimentConfig(configPath).config;
  const trialsRoot = batchTrialsRoot(root, config);
  const plan = generatePlan(config, loadExperimentConfig(configPath).digest, root);
  const journalFile = batchJournalPath(root, config);
  const slot = plan.slots[0]!;
  const baseId = batchTrialId(NAME, slot);
  appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: 1 });
  appendJournal(journalFile, { kind: "launched", slot_id: slot.slot_id, trial_id: baseId });
  writeTrial(trialsRoot, baseId, {
    grades: [],
    submissionStatus: "incomplete",
    errors: [{ phase: "submission", kind: "collection_incomplete", message: "incomplete", at: "2026-01-01T00:00:00Z" }],
  });

  const launched: string[] = [];
  const result = await executeBatch({
    configPath,
    root,
    replacements: [slot.slot_id],
    preflightFn: () => readyPreflight(true),
    runFn: async (options) => {
      launched.push(options.trialId);
      const dir = writeTrial(options.outDir as string, options.trialId);
      const record = JSON.parse(readFileSync(path.join(dir, "trial.json"), "utf8")) as TrialRecord;
      return {
        trial_id: record.trial_id,
        trial_dir: dir,
        phases: record.phases,
        submission: record.submission,
        grades: record.grades,
        errors: record.errors,
      };
    },
    collectFn: async () => ({
      trial_id: baseId,
      submission: null,
      new_grade: null,
      grades: [],
    }),
    freeBytesFn: () => 10_000_000_000,
  });

  const replacementId = `${baseId}-x1`;
  assert.deepEqual(launched, [replacementId]);
  assert.ok(result.launched.some((launchedTrial) => launchedTrial.trial_id === replacementId));
  const journal = readJournal(journalFile);
  const replacement = journal.entries.find((entry) => entry.kind === "replacement");
  assert.equal(replacement?.["slot_id"], slot.slot_id);
  assert.equal(replacement?.["trial_id"], replacementId);
  assert.equal(replacement?.["replaces"], baseId);

  const exported = buildBatchExport({ configPath, root });
  assert.equal(exported.counts.planned_slots, 1);
  assert.equal(exported.counts.started_slots, 1);
  assert.equal(exported.slots[0]?.attempts.length, 2);
  assert.deepEqual(
    exported.slots[0]?.attempts.map((attempt) => attempt.trial_id),
    [baseId, replacementId],
  );
  assert.ok(exported.slots[0]?.attempts.every((attempt) => attempt.slot_id === slot.slot_id));
  assert.equal(exported.counts.invalid_trials, 1);
  assert.equal(exported.counts.judged_trials, 1);
  assert.equal(exported.counts.passed, 1);
});
