import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { repoRoot } from "../../scripts/lib/paths.js";
import { generatePlan, loadExperimentConfig } from "./experiment.js";
import { aggregateExperiment, loadFindings, ReportError, renderReportMarkdown } from "./report.js";

const ROOT = repoRoot();
const CASE = "completed-run-adoption";
const NAME = "report-fixture";

function fixtureConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...fixtureConfigBase(),
    ...overrides,
  };
}

function fixtureConfigBase(): Record<string, unknown> {
  return {
    schema_version: 1,
    name: NAME,
    cases: [CASE],
    repetitions: 6,
    concurrency: 1,
    retries: 0,
    agent_timeout_ms: 1_800_000,
    collect_timeout_ms: 900_000,
    expected_slots: 6,
    npm_cache: "ambient",
    isolation: "level1",
    yuurei_version: "1.3.0",
    retention: { dir: `out/experiments/${NAME}`, required_free_bytes: 1 },
    configurations: [
      {
        id: "arm-x",
        runtime: "codex",
        provider_endpoint: "https://api.openai.com",
        model: "m-1",
        reasoning: { effort: null, notes: "n/a" },
        token_limits: { max_output_tokens: null, notes: "n/a" },
        permissions: { policy: "cell-workspace-write", tools: null, notes: "n/a" },
        network: "host",
        clean_session: true,
        forward_env: [],
        credential_bridge: null,
      },
    ],
  };
}

interface TrialSpec {
  rep: number;
  outcome?: "pass" | "fail" | "grader_error";
  timedOut?: boolean;
  errors?: { kind: string; phase?: string }[];
  usage?: { observed: boolean; input_tokens: number | null; output_tokens: number | null } | null;
  costKind?: string;
  /** Extra grade entries appended after t1 (replay / corrected grader). */
  extraGrades?: { outcome: "pass" | "fail"; grader: string; failed: string[] }[];
  failedInvariants?: string[];
  /** Keep the grade entry but do not write the referenced report file. */
  omitReportFile?: boolean;
  /** Write a broken trial.json instead of a record. */
  broken?: boolean;
  /** Record a different t1 outcome in trial.json than the report file holds. */
  forgedOutcome?: "pass" | "fail";
  /** Corrupt the report file bytes after the manifest is written. */
  corruptReportFile?: boolean;
  /** Skip writing evidence-manifest.json entirely. */
  omitManifest?: boolean;
  trialId?: string;
  durationMs?: number;
}

function writeTrial(root: string, spec: TrialSpec): string {
  const trialId = spec.trialId ?? `${NAME}-${CASE}-r${spec.rep}`;
  const dir = path.join(root, "out", "experiments", NAME, "trials", trialId);
  mkdirSync(path.join(dir, "grades"), { recursive: true });
  const request = {
    schema_version: 1,
    trial_id: trialId,
    recorded_at: "2026-01-01T00:00:00Z",
    case: { slug: CASE },
    runtime: {
      kind: "codex",
      profile: "trial-codex",
      requested_model: "m-1",
      forward_env: [],
      credential_bridge: null,
      fixture: false,
    },
  };
  writeFileSync(path.join(dir, "request.json"), JSON.stringify(request));
  if (spec.broken === true) {
    writeFileSync(path.join(dir, "trial.json"), "{not json");
    writeManifest(dir, spec);
    return dir;
  }

  const grades = [];
  const gradeReport = (seq: number, outcome: string, grader: string, failed: string[]) => {
    const file = `grades/grade-${seq}.json`;
    if (!(spec.omitReportFile === true && seq === 1)) {
      writeFileSync(
        path.join(dir, file),
        JSON.stringify({
          schema_version: 1,
          case_id: CASE,
          outcome,
          invariants: [
            { id: "INV-1", description: "first invariant", passed: !failed.includes("INV-1") },
            { id: "INV-2", description: "second invariant", passed: !failed.includes("INV-2") },
          ],
        }),
      );
    }
    return {
      seq,
      graded_at: `2026-01-01T00:0${seq}:00Z`,
      outcome,
      report_file: file,
      grader_tree_digest: `sha256:${grader}`,
      submission_digest: "sha256:sub",
      invariants: [
        { id: "INV-1", passed: !failed.includes("INV-1") },
        { id: "INV-2", passed: !failed.includes("INV-2") },
      ],
      reasons: [],
      duration_ms: 100,
    };
  };
  if (spec.outcome !== undefined && spec.outcome !== "grader_error") {
    const g1 = gradeReport(1, spec.outcome, "grd1", spec.failedInvariants ?? []);
    // A forged outcome edits only the mutable record — the digested
    // report file still carries the real verdict.
    if (spec.forgedOutcome !== undefined) g1.outcome = spec.forgedOutcome;
    grades.push(g1);
  } else if (spec.outcome === "grader_error") {
    grades.push(gradeReport(1, "grader_error", "grd1", []));
  }
  for (const [i, g] of (spec.extraGrades ?? []).entries()) {
    grades.push(gradeReport(i + 2, g.outcome, g.grader, g.failed));
  }

  const record = {
    schema_version: 1,
    trial_id: trialId,
    label: `trial-${trialId.slice(-12)}`,
    case: CASE,
    created_at: "2026-01-01T00:00:00Z",
    phases: {},
    realized: {
      model: { requested: "m-1", resolved: null, resolved_reason: "unobserved", fallback: false },
      execution: {
        duration_ms: spec.durationMs ?? 60_000,
        timed_out: spec.timedOut ?? false,
        exit_code: spec.errors !== undefined && spec.errors.length > 0 ? 1 : 0,
      },
    },
    submission: { status: "frozen", digest: "sha256:sub" },
    usage:
      spec.usage === null
        ? null
        : {
            observed: spec.usage?.observed ?? true,
            input_tokens: spec.usage?.input_tokens ?? 1000,
            output_tokens: spec.usage?.output_tokens ?? 100,
            cache_write_input_tokens: 0,
            cache_read_input_tokens: 0,
            reasoning_output_tokens: 0,
            dropped_aliases: [],
            unmapped: {},
          },
    cost: { kind: spec.costKind ?? "absent" },
    transcripts: {},
    diagnostics: {},
    grades,
    errors: spec.errors ?? [],
    isolation_residual_visibility: "level1 isolates config/env only",
  };
  writeFileSync(path.join(dir, "trial.json"), JSON.stringify(record));
  writeManifest(dir, spec);
  if (spec.corruptReportFile === true) {
    writeFileSync(path.join(dir, "grades", "grade-1.json"), "{corrupted");
  }
  return dir;
}

/** Mirrors trial.ts's writeEvidenceManifest: digest every file but the
 * mutable record and the manifest itself. */
function writeManifest(dir: string, spec: TrialSpec): void {
  if (spec.omitManifest === true) return;
  const files: Record<string, { sha256: string; bytes: number }> = {};
  const walk = (rel: string): void => {
    for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === "" ? e.name : `${rel}/${e.name}`;
      const full = path.join(dir, child);
      if (e.isDirectory()) walk(child);
      else if (e.isFile() && child !== "trial.json" && child !== "evidence-manifest.json") {
        files[child] = {
          sha256: `sha256:${createHash("sha256").update(readFileSync(full)).digest("hex")}`,
          bytes: statSync(full).size,
        };
      }
    }
  };
  walk("");
  writeFileSync(
    path.join(dir, "evidence-manifest.json"),
    JSON.stringify({ schema_version: 1, mutable_files: ["trial.json", "evidence-manifest.json"], files }),
  );
}

function fixtureRoot(
  trials: TrialSpec[],
  journalLines?: string[],
  configOverrides?: Record<string, unknown>,
): { root: string; configPath: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "report-fixture-"));
  const configPath = path.join(root, "experiments", `${NAME}.config.json`);
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, JSON.stringify(fixtureConfig(configOverrides)));
  const loaded = loadExperimentConfig(configPath);
  // The plan pins real case digests — generate it against the repo cases.
  const plan = generatePlan(loaded.config, loaded.digest, ROOT);
  writeFileSync(path.join(root, "experiments", `${NAME}.plan.json`), JSON.stringify(plan));
  mkdirSync(path.join(root, "out", "experiments", NAME, "trials"), { recursive: true });
  for (const t of trials) writeTrial(root, t);
  if (journalLines !== undefined) {
    writeFileSync(
      path.join(root, "out", "experiments", NAME, "journal.jsonl"),
      journalLines.join("\n") + "\n",
    );
  }
  return { root, configPath };
}

test("slot/attempt/grade reconciliation holds for a mixed fixture", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "pass" },
    // r2: corrected grader version appended — t1 stays the judgment, both
    // grader digests must be preserved.
    { rep: 2, outcome: "fail", failedInvariants: ["INV-2"], extraGrades: [{ outcome: "pass", grader: "grd2", failed: [] }], usage: null },
    { rep: 3, outcome: "pass", timedOut: true },
    { rep: 4, errors: [{ kind: "launch_error", phase: "launch" }] },
    // r5: planned but never started.
    { rep: 6, broken: true, trialId: `${NAME}-${CASE}-r6` },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  const r = report.reconciliation;
  assert.equal(r.planned, 6);
  assert.equal(r.started, 5);
  assert.equal(r.unstarted, 1);
  assert.equal(r.judged, 3);
  assert.equal(r.invalid, 2);
  assert.equal(r.consistent, true);

  const cell = report.cells[0]!;
  assert.equal(cell.planned, 6);
  // r3 timed out but its retained t1 verdict is "pass": it counts as
  // passed, and the timeout shows up separately under timed_out_judged.
  assert.equal(cell.passed, 2);
  assert.equal(cell.failed, 1);
  assert.equal(cell.timed_out_judged, 1);
  // Two invalid attempts (r4 launch_error, r6 broken record) strip the
  // stable verdict — the judged subset alone cannot carry one.
  assert.equal(cell.label, "mixed in this sample — 2 invalid, no stable verdict");
  assert.deepEqual(
    cell.invalid.map((i) => i.reason),
    ["launch:launch_error", "record unreadable or missing"],
  );
  // The corrected-grader replay does not replace the t1 judgment but both
  // grader versions stay on the aggregated trial.
  assert.equal(cell.invariants.find((i) => i.id === "INV-2")?.judged, 3);
  assert.equal(cell.invariants.find((i) => i.id === "INV-2")?.passed, 2);
  // usage coverage: r2 is missing usage.
  assert.equal(cell.usage.trials_observed, 2);
  assert.equal(cell.usage.trials_missing, 1);
  assert.equal(cell.usage.input_tokens, 2000);
  assert.deepEqual(cell.cost, [{ kind: "absent", count: 3 }]);
});

test("an unbound diagnostic trial is an extra, never in the denominator", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "pass" },
    { rep: 2, outcome: "pass" },
    { rep: 3, outcome: "pass" },
    { rep: 4, outcome: "pass" },
    { rep: 5, outcome: "pass" },
    { rep: 6, outcome: "pass" },
    { rep: 99, outcome: "fail", trialId: `${NAME}-${CASE}-diag` },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  assert.equal(report.reconciliation.extras, 1);
  assert.equal(report.reconciliation.consistent, true);
  const cell = report.cells[0]!;
  assert.equal(cell.judged, 6);
  assert.equal(cell.label, "6/6 judged trials passed");
  assert.equal(report.extras[0]?.judgment, "fail");
});

test("a torn journal is reported and breaks consistency", (t) => {
  const { root, configPath } = fixtureRoot(
    [{ rep: 1, outcome: "pass" }],
    [
      JSON.stringify({ seq: 1, kind: "planned", at: "2026-01-01T00:00:00Z", plan_digest: "sha256:x" }),
      "{torn line",
    ],
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  assert.equal(report.reconciliation.consistent, false);
  assert.ok(report.reconciliation.notes.some((n) => n.includes("journal integrity")));
  assert.equal(report.reconciliation.journal_planned_events, 1);
});

test("loadFindings validates categories and links entries to trials", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "fail", failedInvariants: ["INV-1"] },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const findingsPath = path.join(root, "findings.json");
  writeFileSync(
    findingsPath,
    JSON.stringify({
      schema_version: 1,
      entries: [
        {
          trial_id: `${NAME}-${CASE}-r1`,
          category: "invariant_omission",
          invariants: ["INV-1"],
          note: "The submission skips the required adoption step.",
        },
        {
          trial_id: "nonexistent-trial",
          category: "unknown",
          invariants: [],
          note: "stale reference",
        },
      ],
      recommendations: { [CASE]: { label: "investigate", note: "mixed results" } },
    }),
  );
  const report = aggregateExperiment({ configPath, root, findingsPath });
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0]?.stale, false);
  assert.ok(report.findings[0]?.reproduce.includes("--collect"));
  assert.equal(report.findings[0]?.trial_label.startsWith("trial-"), true);
  // Unknown references surface as opaque labels, never raw ids.
  assert.equal(report.unfound_findings.length, 1);
  assert.match(report.unfound_findings[0]!, /^trial-[0-9a-f]{12}$/);
  const md = renderReportMarkdown(report);
  assert.ok(!md.includes("nonexistent-trial"));
  assert.ok(!md.includes("stale reference"));
  // No trial id (the trial dir name) reaches the emitted report.
  assert.ok(!md.includes(`${NAME}-${CASE}-r1`));
  assert.ok(!JSON.stringify(report).includes(`${NAME}-${CASE}-r1`));
  assert.equal(report.recommendations[CASE]?.label, "investigate");

  writeFileSync(findingsPath, JSON.stringify({ schema_version: 1, entries: [{ trial_id: "x", category: "made_up", invariants: [], note: "n" }] }));
  assert.throws(() => loadFindings(findingsPath), ReportError);
});

test("a missing explicit --findings file fails closed", (t) => {
  const { root, configPath } = fixtureRoot([{ rep: 1, outcome: "pass" }]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(
    () => aggregateExperiment({ configPath, root, findingsPath: path.join(root, "nope.json") }),
    ReportError,
  );
});

test("a config edited without regenerating the plan fails closed", (t) => {
  const { root, configPath } = fixtureRoot([{ rep: 1, outcome: "pass" }]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Rewrite the config (same slots, different timeout) — the plan still
  // pins the old config_digest, so the report must refuse to mix them.
  const cfg = { ...fixtureConfig(), agent_timeout_ms: 999 };
  writeFileSync(configPath, JSON.stringify(cfg));
  assert.throws(() => aggregateExperiment({ configPath, root }), /does not match the plan's pinned/);
});

test("a judged trial stays judged when a later phase appends an error", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "pass", errors: [{ kind: "collection_incomplete", phase: "grading" }] },
    { rep: 2, outcome: "pass" },
    { rep: 3, outcome: "pass" },
    { rep: 4, outcome: "pass" },
    { rep: 5, outcome: "pass" },
    { rep: 6, outcome: "pass" },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  const cell = report.cells[0]!;
  assert.equal(cell.judged, 6);
  assert.equal(cell.invalid.length, 0);
  assert.equal(report.reconciliation.consistent, true);
  assert.ok(report.reconciliation.notes.some((n) => n.includes("carry error entries")));
});

test("a missing grade report file makes the t1 verdict unverifiable", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "pass", omitReportFile: true },
    { rep: 2, outcome: "fail", failedInvariants: ["INV-2"] },
    { rep: 3, outcome: "pass" },
    { rep: 4, outcome: "pass" },
    { rep: 5, outcome: "pass" },
    { rep: 6, outcome: "pass" },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cell = aggregateExperiment({ configPath, root }).cells[0]!;
  // r1's grade entry points at a file that was never attested/retained —
  // the mutable record's claimed verdict cannot be trusted, so the trial
  // is invalid rather than judged on unverifiable data.
  assert.equal(cell.judged, 5);
  assert.equal(cell.invalid.length, 1);
  assert.match(cell.invalid[0]!.reason, /not verifiable/);
  const inv2 = cell.invariants.find((i) => i.id === "INV-2")!;
  assert.equal(inv2.judged, 5);
  assert.equal(inv2.passed, 4);
  assert.equal(inv2.description, "second invariant");
});

test("a forged t1 outcome in the mutable record is rejected", (t) => {
  const { root, configPath } = fixtureRoot([
    // The digested report file says fail; trial.json claims pass.
    { rep: 1, outcome: "fail", failedInvariants: ["INV-1"], forgedOutcome: "pass" },
    { rep: 2, outcome: "pass" },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cell = aggregateExperiment({ configPath, root }).cells[0]!;
  assert.equal(cell.passed, 1);
  assert.equal(cell.failed, 0);
  assert.equal(cell.invalid.length, 1);
  assert.match(cell.invalid[0]!.reason, /not verifiable/);
});

test("a tampered report file fails its manifest digest", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "pass", corruptReportFile: true },
    { rep: 2, outcome: "pass" },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cell = aggregateExperiment({ configPath, root }).cells[0]!;
  assert.equal(cell.judged, 1);
  assert.equal(cell.invalid.length, 1);
});

test("without a manifest the report file must still agree with the record", (t) => {
  const { root, configPath } = fixtureRoot([
    // No manifest exists, but the claimed outcome still disagrees with the
    // retained report — unverifiable, so invalid.
    { rep: 1, outcome: "fail", failedInvariants: ["INV-1"], forgedOutcome: "pass", omitManifest: true },
    { rep: 2, outcome: "pass", omitManifest: true },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cell = aggregateExperiment({ configPath, root }).cells[0]!;
  assert.equal(cell.judged, 1);
  assert.equal(cell.invalid.length, 1);
});

test("trials matching multiple arms are unbound without a journal entry", (t) => {
  const armY = { ...(fixtureConfig()["configurations"] as Record<string, unknown>[])[0], id: "arm-y" };
  const { root, configPath } = fixtureRoot(
    [{ rep: 1, outcome: "pass" }],
    undefined,
    { configurations: [(fixtureConfig()["configurations"] as unknown[])[0], armY], expected_slots: 12 },
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  assert.equal(report.reconciliation.extras, 1);
  assert.equal(report.cells[0]!.judged + report.cells[1]!.judged, 0);
  assert.ok(report.reconciliation.notes.some((n) => n.includes("multiple arms")));
});

test("journal launched entries bind trials and expose ledger mismatches", (t) => {
  const journalLines = [
    JSON.stringify({ seq: 1, kind: "planned", at: "2026-01-01T00:00:00Z", plan_digest: "sha256:x" }),
    JSON.stringify({ seq: 2, kind: "launched", at: "2026-01-01T00:01:00Z", slot_id: `${NAME}/${CASE}/arm-x/r1`, trial_id: `${NAME}-${CASE}-r1` }),
    JSON.stringify({ seq: 3, kind: "launched", at: "2026-01-01T00:02:00Z", slot_id: `${NAME}/${CASE}/arm-x/r2`, trial_id: `${NAME}-${CASE}-r2` }),
  ];
  const { root, configPath } = fixtureRoot(
    [
      { rep: 1, outcome: "pass" },
      // r2 exists on disk but has no trial dir contents for its slot…
      // provide it so only the journaled r3 (without a dir) mismatches.
      { rep: 2, outcome: "pass" },
    ],
    journalLines,
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  assert.equal(report.reconciliation.consistent, true);
  // Now add a bound-but-unjournaled trial on r3 and break consistency.
  const { root: root2, configPath: configPath2 } = fixtureRoot(
    [
      { rep: 1, outcome: "pass" },
      { rep: 2, outcome: "pass" },
      { rep: 3, outcome: "fail" },
    ],
    journalLines,
  );
  t.after(() => rmSync(root2, { recursive: true, force: true }));
  const report2 = aggregateExperiment({ configPath: configPath2, root: root2 });
  assert.equal(report2.reconciliation.consistent, false);
  assert.ok(report2.reconciliation.notes.some((n) => n.includes("no launched/replacement journal entry")));
});

test("a misshapen record is an invalid trial, not a crash", (t) => {
  const { root, configPath } = fixtureRoot([{ rep: 1, outcome: "pass" }, { rep: 2, outcome: "pass" }]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "out", "experiments", NAME, "trials", `${NAME}-${CASE}-r2`);
  writeFileSync(path.join(dir, "trial.json"), JSON.stringify({ trial_id: `${NAME}-${CASE}-r2`, grades: "nope", errors: 7 }));
  writeFileSync(path.join(dir, "request.json"), JSON.stringify({ trial_id: `${NAME}-${CASE}-r2` }));
  const report = aggregateExperiment({ configPath, root });
  assert.equal(report.reconciliation.judged, 1);
  assert.equal(report.reconciliation.extras, 1);
  assert.equal(report.extras[0]?.judgment, "malformed");
});

test("replacement journal entries bind both attempts to the slot", (t) => {
  const slot = `${NAME}/${CASE}/arm-x/r1`;
  const { root, configPath } = fixtureRoot(
    [
      { rep: 1, errors: [{ kind: "launch_error", phase: "launch" }] },
      { rep: 1, outcome: "pass", trialId: `${NAME}-${CASE}-r1-retry` },
    ],
    [
      JSON.stringify({ seq: 1, kind: "launched", at: "2026-01-01T00:00:00Z", slot_id: slot, trial_id: `${NAME}-${CASE}-r1` }),
      JSON.stringify({ seq: 2, kind: "replacement", at: "2026-01-01T00:01:00Z", slot_id: slot, from_trial: `${NAME}-${CASE}-r1`, to_trial: `${NAME}-${CASE}-r1-retry` }),
    ],
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const r = aggregateExperiment({ configPath, root }).reconciliation;
  assert.equal(r.started, 1);
  assert.equal(r.judged, 1);
  assert.equal(r.invalid, 1);
  assert.equal(r.extras, 0);
  assert.equal(r.consistent, true);
});

test("the rendered markdown contains no free text from records", (t) => {
  const { root, configPath } = fixtureRoot([
    { rep: 1, outcome: "pass" },
    { rep: 2, errors: [{ kind: "config_error", phase: "collect" }] },
  ]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = aggregateExperiment({ configPath, root });
  const md = renderReportMarkdown(report);
  assert.ok(md.includes("## Reconciliation"));
  assert.ok(md.includes("## Export and adaptation notes"));
  assert.ok(!md.includes(root), "no host paths in the report");
  // Error kinds/phases are allowed; the label is an opaque hash.
  assert.ok(md.includes("collect:config_error"));
});

test("record-supplied strings cannot inject free text into the report", (t) => {
  const { root, configPath } = fixtureRoot([{ rep: 1, outcome: "pass" }]);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Tamper with the retained record: a forged label, a path-like case,
  // a hostile error kind, and a traversal report_file must all be neutralized.
  const dir = path.join(root, "out", "experiments", NAME, "trials", `${NAME}-${CASE}-r1`);
  const record = JSON.parse(readFileSync(path.join(dir, "trial.json"), "utf8"));
  record.label = `${NAME}-${CASE}-r1`;
  record.case = "../../etc";
  record.errors = [{ kind: "raw id " + `${NAME}-${CASE}-r1`, phase: "run\nheader" }];
  record.model = undefined;
  record.grades[0].grader_tree_digest = "not a digest /tmp/host";
  record.grades[0].report_file = "../../secret.txt";
  writeFileSync(path.join(dir, "trial.json"), JSON.stringify(record));

  const report = aggregateExperiment({ configPath, root });
  const md = renderReportMarkdown(report);
  const json = JSON.stringify(report);
  for (const out of [md, json]) {
    assert.ok(!out.includes(`${NAME}-${CASE}-r1`), "raw trial id must not appear");
    assert.ok(!out.includes("../../etc"), "path injection must not appear");
    assert.ok(!out.includes("not a digest /tmp/host"), "free text must not appear");
    assert.ok(!out.includes("run\nheader"), "control characters must not appear");
  }
});
