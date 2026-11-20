import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "../../scripts/lib/paths.js";
import {
  loadExperimentConfig,
  type ExperimentConfig,
  type ExperimentPlan,
} from "./experiment.js";
import { readJournal, type JournalEntry } from "./journal.js";
import type { GradeEntry, RequestedTrial, TrialRecord } from "./trial.js";

/**
 * Deterministic pilot aggregator (#29): reads the frozen plan, the journal,
 * and immutable trial records (request.json / trial.json / grades/*.json)
 * and produces a sanitized per-case × arm report plus a machine-readable
 * summary. No model or API calls; nothing is executed against a submission
 * here — reproduction instructions point at the retained artifacts.
 *
 * Sanitization is allow-list: only opaque trial labels, case slugs, arm ids,
 * digests, enums, counts, repo-relative paths, case-authored invariant text,
 * and maintainer-authored findings are emitted. Free text from records
 * (diagnostics, phase details, error messages) never reaches the report.
 */

export class ReportError extends Error {
  constructor(
    public readonly kind: "usage_error" | "config_error" | "record_error",
    message: string,
  ) {
    super(message);
    this.name = "ReportError";
  }
}

// ------------------------------------------------------------- findings ----

export const FINDING_CATEGORIES = [
  "task_misunderstanding",
  "invariant_omission",
  "state_recovery_defect",
  "implementation_defect",
  "verification_gap",
  "resource_exhaustion",
  "setup_failure",
  "runtime_failure",
  "capture_failure",
  "grader_failure",
  "unknown",
] as const;

export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export interface FindingEntry {
  trial_id: string;
  category: FindingCategory;
  /** Invariant ids this classification blames; must be failed in the t1 grade. */
  invariants: string[];
  /** Maintainer-authored analysis — this text lands verbatim in the report. */
  note: string;
}

export interface FindingsFile {
  schema_version: 1;
  entries: FindingEntry[];
  /** Per case: "baseline" | "investigate" | "expand" — with a one-line why. */
  recommendations: Record<string, { label: string; note: string }>;
}

export function loadFindings(file: string): FindingsFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ReportError("record_error", `findings file is unreadable JSON: ${error}`);
  }
  const rec = parsed as Record<string, unknown>;
  if (rec?.["schema_version"] !== 1 || !Array.isArray(rec["entries"])) {
    throw new ReportError("record_error", `findings ${file}: schema_version:1 + entries[] required`);
  }
  const entries: FindingEntry[] = [];
  for (const [i, raw] of rec["entries"].entries()) {
    const e = raw as Record<string, unknown>;
    if (typeof e?.["trial_id"] !== "string" || typeof e["note"] !== "string") {
      throw new ReportError("record_error", `findings entry ${i}: trial_id and note are required strings`);
    }
    const category = e["category"];
    if (!(FINDING_CATEGORIES as readonly string[]).includes(category as string)) {
      throw new ReportError("record_error", `findings entry ${i}: unknown category "${String(category)}"`);
    }
    const invariants = e["invariants"] ?? [];
    if (!Array.isArray(invariants) || invariants.some((v) => typeof v !== "string")) {
      throw new ReportError("record_error", `findings entry ${i}: invariants must be a string array`);
    }
    entries.push({
      trial_id: e["trial_id"] as string,
      category: category as FindingCategory,
      invariants: invariants as string[],
      note: e["note"] as string,
    });
  }
  const recommendations: FindingsFile["recommendations"] = {};
  const recs = rec["recommendations"] ?? {};
  for (const [slug, value] of Object.entries(recs as Record<string, unknown>)) {
    const v = value as Record<string, unknown>;
    if (typeof v?.["label"] !== "string" || typeof v["note"] !== "string") {
      throw new ReportError("record_error", `recommendation "${slug}": label and note are required`);
    }
    if (!["baseline", "investigate", "expand"].includes(v["label"] as string)) {
      throw new ReportError("record_error", `recommendation "${slug}": label must be baseline|investigate|expand`);
    }
    recommendations[slug] = { label: v["label"] as string, note: v["note"] as string };
  }
  return { schema_version: 1, entries, recommendations };
}

// --------------------------------------------------------- trial loading ----

export type TrialJudgment =
  | "pass"
  | "fail"
  | "timeout-with-grade"
  | "infra_error"
  | "ungraded"
  | "malformed";

export interface AggregatedTrial {
  trial_id: string;
  /** Opaque label — the only identifier the report prints. */
  label: string;
  case: string;
  arm: string | null;
  /** Arms the request could belong to; >1 means ambiguous attribution. */
  arm_candidates: number;
  repetition: number | null;
  slot_id: string | null;
  judgment: TrialJudgment;
  /** Why a non-judged trial does not enter the denominator. */
  excluded_reason: string | null;
  grades: {
    seq: number;
    outcome: string;
    grader_tree_digest: string;
    submission_digest: string;
    /** The grade entry's own invariant list — the per-invariant denominator. */
    invariants: { id: string; passed: boolean }[];
    failed_invariants: string[];
    report_file: string;
  }[];
  /** All distinct grader versions that judged this submission. */
  grader_versions: string[];
  /** `phase:kind` pairs from record.errors — kept even on judged trials. */
  error_kinds: string[];
  duration_ms: number | null;
  timed_out: boolean;
  exit_code: number | null;
  usage: {
    observed: boolean;
    input_tokens: number | null;
    output_tokens: number | null;
    dropped_aliases: string[];
  } | null;
  cost_kind: string | null;
  model_requested: string | null;
  model_resolved: string | null;
  model_fallback: boolean | null;
  submission_status: string | null;
  submission_digest: string | null;
  /** Repo-relative trial dir for reproduction instructions. */
  trial_dir: string;
}

const INFRA_GRADE_OUTCOMES = new Set(["grader_error", "environment_error", "agent_error"]);

// Record-supplied strings are untrusted: a hand-edited trial.json must not
// be able to inject a raw trial id, a host path, or free text into the
// report. Everything a record contributes passes through these allow-lists
// before it can be emitted or used for file access.
const SAFE_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:+-]{0,127}$/;
// Slot ids are path-shaped ("exp/case/arm/r1"); digests are "sha256:..." —
// both still collapse to a placeholder when a record carries free text.
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,199}$/;
const SAFE_DIGEST = /^sha256:[A-Za-z0-9]{1,128}$/;
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_RELFILE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const safeToken = (v: unknown, fallback = "unknown"): string =>
  typeof v === "string" && SAFE_TOKEN.test(v) ? v : fallback;
const safeDigest = (v: unknown): string =>
  typeof v === "string" && SAFE_DIGEST.test(v) ? v : "malformed";
const safeId = (v: unknown): string =>
  typeof v === "string" && SAFE_ID.test(v) ? v : "unknown";
const safeSlug = (v: unknown): string =>
  typeof v === "string" && SAFE_SLUG.test(v) ? v : "?";
const safeNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
// A record may only name a plain relative file inside its own directory.
const safeRelFile = (v: unknown): string | null =>
  typeof v === "string" && SAFE_RELFILE.test(v) ? v : null;

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/**
 * Arms matching the request's runtime+model. More than one means the arm
 * is not derivable from the request alone — such a trial is only bound
 * when the journal names its slot.
 */
function armCandidates(config: ExperimentConfig, request: RequestedTrial | null): string[] {
  if (request === null) return [];
  return config.configurations
    .filter(
      (arm) =>
        arm.runtime === request.runtime.kind &&
        arm.model === request.runtime.requested_model,
    )
    .map((a) => a.id);
}

function repForTrialId(trialId: string): number | null {
  const m = /-r(\d+)$/.exec(trialId);
  return m === null ? null : Number(m[1]);
}

interface EvidenceManifest {
  mutable_files?: string[];
  files?: Record<string, { sha256?: string }>;
}

/**
 * trial.json is a mutable live record — the evidence manifest attests it
 * only as mutable, never digested. The verdict-bearing artifacts a report
 * can trust are request.json and grades/*.json, both digested there. A
 * grade entry is verified, not trusted: the manifest must list its
 * report_file with a matching sha256, and the report's own outcome and
 * invariant results must agree with what the mutable record claims.
 */
function loadTrial(config: ExperimentConfig, dir: string): AggregatedTrial {
  const trialDir = path.join(dir);
  const record = readJson<TrialRecord>(path.join(trialDir, "trial.json"));
  const request = readJson<RequestedTrial>(path.join(trialDir, "request.json"));
  const manifest = readJson<EvidenceManifest>(path.join(trialDir, "evidence-manifest.json"));
  const digestOf = (rel: string): string | null => {
    try {
      return `sha256:${createHash("sha256").update(readFileSync(path.join(trialDir, rel))).digest("hex")}`;
    } catch {
      return null;
    }
  };
  // A listed file must match its attested digest; an unlisted file in a
  // dir that carries a manifest was never attested.
  const evidenceOk = (rel: string): boolean => {
    const expected = manifest?.files?.[rel]?.sha256;
    if (expected === undefined) return manifest?.files === undefined;
    return digestOf(rel) === expected;
  };
  const evidenceNotes: string[] = [];
  // request.json is digested — if it fails verification, nothing it says
  // (arm, case, trial_id) can be used for binding.
  const requestOk = manifest?.files === undefined || evidenceOk("request.json");
  const trustedRequest = requestOk ? request : null;
  if (!requestOk) evidenceNotes.push("request.json digest mismatch");
  const trialId = trustedRequest?.trial_id ?? record?.trial_id ?? path.basename(trialDir);
  // The label is always recomputed — a tampered record cannot choose the
  // identifier the report prints.
  const label = `trial-${createHash("sha256").update(trialId).digest("hex").slice(0, 12)}`;
  const candidates = armCandidates(config, trustedRequest);
  const base: AggregatedTrial = {
    trial_id: trialId,
    label,
    case: safeSlug(record?.case ?? request?.case.slug),
    arm: candidates.length === 1 ? candidates[0]! : null,
    arm_candidates: candidates.length,
    repetition: repForTrialId(trialId),
    slot_id: null,
    judgment: "malformed",
    excluded_reason: "record unreadable or missing",
    grades: [],
    grader_versions: [],
    error_kinds: [],
    duration_ms: null,
    timed_out: false,
    exit_code: null,
    usage: null,
    cost_kind: null,
    model_requested: null,
    model_resolved: null,
    model_fallback: null,
    submission_status: null,
    submission_digest: null,
    trial_dir: trialDir,
  };
  if (record === null) return base;

  base.case = safeSlug(record.case);
  base.duration_ms = safeNumber(record.realized?.execution?.duration_ms);
  base.timed_out = record.realized?.execution?.timed_out === true;
  base.exit_code = safeNumber(record.realized?.execution?.exit_code);
  base.usage = record.usage
    ? {
        observed: record.usage.observed === true,
        input_tokens: safeNumber(record.usage.input_tokens),
        output_tokens: safeNumber(record.usage.output_tokens),
        dropped_aliases: (record.usage.dropped_aliases ?? [])
          .filter((a): a is string => typeof a === "string" && SAFE_TOKEN.test(a)),
      }
    : null;
  const safeTokenOrNull = (v: unknown): string | null =>
    v === null || v === undefined ? null : safeToken(v);
  const safeDigestOrNull = (v: unknown): string | null =>
    v === null || v === undefined ? null : safeDigest(v);
  base.cost_kind = safeTokenOrNull(record.cost?.kind);
  base.model_requested = safeTokenOrNull(record.realized?.model.requested);
  base.model_resolved = safeTokenOrNull(record.realized?.model.resolved);
  base.model_fallback = record.realized?.model.fallback === true ? true : record.realized?.model.fallback === false ? false : null;
  base.submission_status = safeTokenOrNull(record.submission?.status);
  base.submission_digest = safeDigestOrNull(record.submission?.digest);

  const grades = (record.grades ?? []).map((g: GradeEntry) => {
    const entry = {
      seq: safeNumber(g.seq) ?? 0,
      outcome: safeToken(g.outcome),
      grader_tree_digest: safeDigest(g.grader_tree_digest),
      submission_digest: safeDigest(g.submission_digest),
      invariants: (g.invariants ?? []).map((i) => ({ id: safeToken(i.id, "?"), passed: i.passed === true })),
      failed_invariants: (g.invariants ?? []).filter((i) => !i.passed).map((i) => safeToken(i.id, "?")),
      report_file: safeRelFile(g.report_file) ?? "",
    };
    // The mutable record's grade entry must agree with the digested
    // report file it points at: manifest-attested bytes, same outcome,
    // same per-invariant verdicts. Anything else is treated as tampered
    // evidence — the trial cannot be judged from it.
    if (entry.report_file === "" || !evidenceOk(entry.report_file)) {
      evidenceNotes.push(
        entry.report_file === "" || entry.report_file === "invalid"
          ? `grade entry seq ${entry.seq} has no verifiable report file`
          : `grade report digest mismatch: ${entry.report_file}`,
      );
      entry.outcome = "evidence-tampered";
      return entry;
    }
    const report = readJson<{ outcome?: unknown; invariants?: { id?: unknown; passed?: unknown }[] }>(
      path.join(trialDir, entry.report_file),
    );
    const repAgrees =
      report !== null &&
      report.outcome === g.outcome &&
      (report.invariants ?? []).length === (g.invariants ?? []).length &&
      (report.invariants ?? []).every((i) => {
        const claimed = (g.invariants ?? []).find((c) => c.id === i.id);
        return claimed !== undefined && (claimed.passed === true) === (i.passed === true);
      });
    if (!repAgrees) {
      evidenceNotes.push(`grade report disagrees with record: seq ${entry.seq}`);
      entry.outcome = "evidence-tampered";
    }
    return entry;
  });
  base.grades = grades;
  base.grader_versions = [...new Set(grades.map((g) => g.grader_tree_digest))];
  // Kinds and phases only — messages are free text and stay out of reports,
  // and even the tokens are allow-listed so a crafted record cannot inject
  // arbitrary strings into the notes.
  base.error_kinds = (record.errors ?? []).map(
    (e) => `${safeToken(e.phase)}:${safeToken(e.kind)}`,
  );
  // Evidence-verification findings ride the same channel — the strings
  // are produced here (no record-supplied text), so they are allow-list
  // safe and surface in reconciliation notes and excluded_reason.
  base.error_kinds.push(...evidenceNotes.map((n) => `evidence:${safeId(n.replaceAll(" ", "_"))}`));

  const first = grades[0];
  if (first !== undefined && first.outcome === "evidence-tampered") {
    // t1's verdict cannot be anchored to digested evidence, so the trial
    // cannot be judged — a mutable record claiming a verdict we cannot
    // verify is invalid, never silently trusted.
    base.judgment = "malformed";
    base.excluded_reason = "t1 grade is not verifiable against digested evidence";
    return base;
  }
  if (first !== undefined && (first.outcome === "pass" || first.outcome === "fail")) {
    // A retained t1 verdict stands even when a later phase appended an
    // error (e.g. a --collect replay that hit a deadline): the submission
    // was judged, and the error is provenance, not a retraction.
    base.judgment = base.timed_out ? "timeout-with-grade" : (first.outcome as "pass" | "fail");
    return base;
  }
  if ((record.errors ?? []).length > 0) {
    base.judgment = "infra_error";
    base.excluded_reason = base.error_kinds.join(", ");
    return base;
  }
  if (first === undefined) {
    base.judgment = "ungraded";
    base.excluded_reason =
      record.submission?.status === "frozen" ? "frozen submission has no grade" : "no submission, no grade";
    return base;
  }
  if (INFRA_GRADE_OUTCOMES.has(first.outcome)) {
    base.judgment = "infra_error";
    base.excluded_reason = `grade entry outcome "${first.outcome}"`;
    return base;
  }
  base.judgment = "ungraded";
  base.excluded_reason = `unrecognized grade outcome "${first.outcome}"`;
  return base;
}

/**
 * A parseable-but-misshapen record must count as an invalid trial, not
 * abort the whole report: any shape error falls back to a malformed entry.
 */
function loadTrialSafe(config: ExperimentConfig, dir: string): AggregatedTrial {
  try {
    return loadTrial(config, dir);
  } catch {
    const trialId = path.basename(dir);
    return {
      trial_id: trialId,
      label: `trial-${createHash("sha256").update(trialId).digest("hex").slice(0, 12)}`,
      case: "?",
      arm: null,
      arm_candidates: 0,
      repetition: repForTrialId(trialId),
      slot_id: null,
      judgment: "malformed",
      excluded_reason: "record has an unexpected shape",
      grades: [],
      grader_versions: [],
      error_kinds: [],
      duration_ms: null,
      timed_out: false,
      exit_code: null,
      usage: null,
      cost_kind: null,
      model_requested: null,
      model_resolved: null,
      model_fallback: null,
      submission_status: null,
      submission_digest: null,
      trial_dir: dir,
    };
  }
}

// ------------------------------------------------------------ aggregate ----

export interface CellReport {
  case: string;
  arm: string;
  planned: number;
  started: number;
  judged: number;
  passed: number;
  failed: number;
  timed_out_judged: number;
  invalid: { trial_label: string; reason: string }[];
  unstarted: number;
  label: string;
  invariants: {
    id: string;
    description: string | null;
    passed: number;
    judged: number;
  }[];
  usage: {
    trials_observed: number;
    /** Observed trials missing at least one token field. */
    trials_partial: number;
    trials_missing: number;
    input_tokens: number | null;
    output_tokens: number | null;
  };
  cost: { kind: string; count: number }[];
  durations_ms: (number | null)[];
}

export interface ExperimentReport {
  experiment: string;
  plan_digest: string;
  config_digest: string;
  generated_from: {
    plan: string;
    journal: string;
    trials_root: string;
    retention_dir: string;
    findings: string | null;
  };
  reconciliation: {
    planned: number;
    journal_planned_events: number;
    /** Distinct plan digests seen in journal `planned` events, in order. */
    plan_digests: string[];
    started: number;
    judged: number;
    invalid: number;
    unstarted: number;
    extras: number;
    /** "journal" when launch entries bound slots; "heuristic" otherwise. */
    binding: "journal" | "heuristic";
    consistent: boolean;
    notes: string[];
  };
  cells: CellReport[];
  extras: { trial_label: string; case: string; arm: string | null; judgment: TrialJudgment }[];
  findings: (Omit<FindingEntry, "trial_id"> & {
    trial_label: string;
    failed_invariants_t1: string[];
    stale: boolean;
    reproduce: string;
  })[];
  /** Every grade entry ever appended per bound trial — verdict history. */
  grade_history: {
    trial_label: string;
    grades: {
      seq: number;
      outcome: string;
      grader_tree_digest: string;
      submission_digest: string;
    }[];
  }[];
  unfound_findings: string[];
  recommendations: Record<string, { label: string; note: string }>;
  confounds: string[];
  visibility_limitations: string;
  models: { arm: string; requested: string | null; resolved: (string | null)[]; fallback: boolean }[];
  cost_coverage_note: string;
}

/** Repo-relative path when inside the root, else a name-only placeholder. */
function reportPath(root: string, p: string): string {
  const rel = path.relative(root, p);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    return `${path.basename(p)}/ (outside repository root)`;
  }
  return rel;
}

function cellLabel(judged: number, passed: number, invalid: number): string {
  if (judged === 0) return "insufficient valid observations";
  const base =
    passed === judged
      ? `${passed}/${judged} judged trials passed`
      : passed === 0
        ? `0/${judged} passed`
        : "mixed in this sample";
  // A cell with invalid attempts (infra defects, malformed records) has no
  // stable verdict — the judged subset passing says nothing about the run.
  return invalid > 0 ? `${base} — ${invalid} invalid, no stable verdict` : base;
}

export function aggregateExperiment(options: {
  configPath: string;
  trialsDir?: string;
  findingsPath?: string;
  root?: string;
}): ExperimentReport {
  const root = options.root ?? repoRoot();
  const configPath = path.resolve(options.configPath);
  const loaded = loadExperimentConfig(configPath);
  const config = loaded.config;
  const planPath = path.join(root, "experiments", `${config.name}.plan.json`);
  if (!existsSync(planPath)) {
    throw new ReportError("config_error", `plan file not found: ${planPath} (run --plan first)`);
  }
  const plan = readJson<ExperimentPlan>(planPath)!;
  // Fail closed on version mixing: cells are enumerated from the config but
  // counts come from the plan — a config edited without regenerating the
  // plan must not silently produce a hybrid report.
  if (loaded.digest !== plan.config_digest) {
    throw new ReportError(
      "config_error",
      `config digest ${loaded.digest} does not match the plan's pinned config_digest ${plan.config_digest} — regenerate the plan (--plan) before reporting`,
    );
  }
  const journalPath = path.join(root, config.retention.dir, "journal.jsonl");
  const journalRead = existsSync(journalPath)
    ? readJournal(journalPath)
    : { ok: true, entries: [] as JournalEntry[], errors: [] as string[] };
  const journal = journalRead.entries;
  const trialsRoot = path.resolve(options.trialsDir ?? path.join(root, config.retention.dir, "trials"));
  const findings =
    options.findingsPath !== undefined
      ? existsSync(options.findingsPath)
        ? loadFindings(options.findingsPath)
        : (() => {
            throw new ReportError("record_error", `findings file not found: ${options.findingsPath}`);
          })()
      : null;

  const trials = (
    existsSync(trialsRoot)
      ? readdirSync(trialsRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => loadTrialSafe(config, path.join(trialsRoot, d.name)))
      : []
  ).sort((a, b) => a.trial_id.localeCompare(b.trial_id));

  // The journal's launched/replacement entries bind slot_id → trial_id
  // authoritatively; the id-suffix heuristic is the fallback for
  // experiment-less trial runs (e.g. `npm run trial` smoke attempts).
  const journalBindings = new Map<string, string>();
  for (const e of journal) {
    const sid = e["slot_id"];
    if (typeof sid !== "string") continue;
    // launched carries trial_id; replacement carries from_trial/to_trial
    // (see journal.test.ts). Both attempts stay bound to the slot.
    const tids =
      e.kind === "launched" ? [e["trial_id"]] : e.kind === "replacement" ? [e["from_trial"], e["to_trial"]] : [];
    for (const tid of tids) if (typeof tid === "string") journalBindings.set(tid, sid);
  }

  // Bind each trial to a plan slot: journal binding first, then
  // case + arm + repetition suffix.
  const slotFor = (t: AggregatedTrial): string | null => {
    const bound = journalBindings.get(t.trial_id);
    if (bound !== undefined) {
      const slot = plan.slots.find((s) => s.slot_id === bound);
      if (slot === undefined) return null;
      t.arm = slot.configuration;
      t.case = slot.case;
      return bound;
    }
    if (t.arm === null || t.repetition === null) return null;
    const slot = plan.slots.find(
      (s) => s.case === t.case && s.configuration === t.arm && s.repetition === t.repetition,
    );
    return slot?.slot_id ?? null;
  };
  for (const t of trials) t.slot_id = slotFor(t);

  const bound = trials.filter((t) => t.slot_id !== null);
  const extras = trials.filter((t) => t.slot_id === null);

  const cells: CellReport[] = [];
  for (const slug of config.cases) {
    for (const arm of config.configurations) {
      const planned = plan.slots.filter((s) => s.case === slug && s.configuration === arm.id).length;
      const cellSlots = plan.slots.filter((s) => s.case === slug && s.configuration === arm.id);
      const inCell = bound.filter((t) => t.case === slug && t.arm === arm.id);
      // `started` counts slots with at least one bound trial; a replacement
      // or diagnostic retry on the same slot counts once here and once per
      // attempt under `invalid`/`judged`.
      const boundSlots = new Set(inCell.map((t) => t.slot_id));
      const started = cellSlots.filter((s) => boundSlots.has(s.slot_id)).length;
      // Counted independently — not `planned - started` — so the
      // `started + unstarted = planned` check in reconciliation is a real
      // cross-check, not a tautology.
      const unstarted = cellSlots.filter((s) => !boundSlots.has(s.slot_id)).length;
      const judged = inCell.filter((t) => ["pass", "fail", "timeout-with-grade"].includes(t.judgment));
      const invalid = inCell
        .filter((t) => !["pass", "fail", "timeout-with-grade"].includes(t.judgment))
        .map((t) => ({ trial_label: t.label, reason: t.excluded_reason ?? t.judgment }));
      // Pass/fail comes from the t1 grade outcome, not the judgment
      // bucket: a timeout-with-grade trial keeps its real verdict and
      // `timed_out_judged` reports the timeout subset separately.
      const passed = judged.filter((t) => t.grades[0]?.outcome === "pass").length;
      const failed = judged.length - passed;
      const timedOut = judged.filter((t) => t.judgment === "timeout-with-grade").length;

      // Invariant ids and descriptions come from the retained grade reports
      // themselves — case-authored text, never agent output.
      const invDescriptions = new Map<string, string>();
      const invMap = new Map<string, { description: string | null; passed: number; judged: number }>();
      for (const t of judged) {
        const t1 = t.grades[0];
        if (t1 === undefined) continue;
        // The report file supplies descriptions only; the grade entry's
        // own invariant list is the denominator so a missing report file
        // cannot skew passed/judged.
        const report = t1.report_file === "" ? null : readJson<{ invariants?: { id: string; description?: string }[] }>(
          path.join(t.trial_dir, t1.report_file),
        );
        for (const inv of report?.invariants ?? []) {
          if (typeof inv.id === "string" && typeof inv.description === "string") {
            // Case-authored text is allow-listed, but still strip control
            // characters and bound length so a tampered retained file
            // cannot smuggle arbitrary payloads into the report.
            invDescriptions.set(
              safeToken(inv.id, "?"),
              // eslint-disable-next-line no-control-regex
              inv.description.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 300),
            );
          }
        }
        for (const inv of t1.invariants) {
          const entry = invMap.get(inv.id) ?? { description: invDescriptions.get(inv.id) ?? null, passed: 0, judged: 0 };
          entry.description ??= invDescriptions.get(inv.id) ?? null;
          entry.judged += 1;
          if (inv.passed) entry.passed += 1;
          invMap.set(inv.id, entry);
        }
      }
      // `observed` is the usage block's own coverage flag; each token
      // field may independently be null. A trial with input tokens but a
      // null output still counts as observed — dropping its input would
      // discard real data. Totals sum whatever fields exist; `partial`
      // flags coverage that is not field-complete.
      const usage = {
        trials_observed: 0,
        trials_partial: 0,
        trials_missing: 0,
        input_tokens: 0,
        output_tokens: 0,
      };
      for (const t of judged) {
        if (t.usage?.observed !== true) {
          usage.trials_missing += 1;
          continue;
        }
        usage.trials_observed += 1;
        if (t.usage.input_tokens === null || t.usage.output_tokens === null) {
          usage.trials_partial += 1;
        }
        usage.input_tokens += t.usage.input_tokens ?? 0;
        usage.output_tokens += t.usage.output_tokens ?? 0;
      }
      const cost = new Map<string, number>();
      for (const t of judged) cost.set(t.cost_kind ?? "absent", (cost.get(t.cost_kind ?? "absent") ?? 0) + 1);

      cells.push({
        case: slug,
        arm: arm.id,
        planned,
        started,
        judged: judged.length,
        passed,
        failed,
        timed_out_judged: timedOut,
        invalid,
        unstarted,
        label: cellLabel(judged.length, passed, invalid.length),
        invariants: [...invMap.entries()].map(([id, v]) => ({ id, ...v })),
        usage: {
          trials_observed: usage.trials_observed,
          trials_partial: usage.trials_partial,
          trials_missing: usage.trials_missing,
          input_tokens: usage.trials_observed > 0 ? usage.input_tokens : null,
          output_tokens: usage.trials_observed > 0 ? usage.output_tokens : null,
        },
        cost: [...cost.entries()].map(([kind, count]) => ({ kind, count })),
        durations_ms: judged.map((t) => t.duration_ms),
      });
    }
  }

  // A finding may reference its trial by opaque label (preferred for
  // committed findings files) or by local trial_id.
  const trialFor = (ref: string): AggregatedTrial | undefined =>
    trials.find((t) => t.label === ref || t.trial_id === ref);
  const asLabel = (ref: string): string =>
    /^trial-[0-9a-f]{12}$/.test(ref) ? ref : `trial-${createHash("sha256").update(ref).digest("hex").slice(0, 12)}`;
  // Unknown references are reported by opaque label too — never the raw id.
  const unfound = (findings?.entries ?? [])
    .filter((f) => trialFor(f.trial_id) === undefined)
    .map((f) => asLabel(f.trial_id));
  // Findings referencing unknown trials are ignored — listed only under
  // unfound_findings, never rendered as if they applied to a trial.
  const findingsReport = (findings?.entries ?? [])
    .filter((f) => trialFor(f.trial_id) !== undefined)
    .map((f) => {
    const trial = trialFor(f.trial_id)!;
    const t1 = trial.grades[0];
    const failedT1 = t1?.failed_invariants ?? [];
    // trial_id stays out of the emitted report — only the opaque label
    // is published, so the label↔id mapping remains local.
    return {
      category: f.category,
      invariants: f.invariants,
      note: f.note,
      trial_label: trial.label,
      failed_invariants_t1: failedT1,
      stale: f.invariants.some((id) => !failedT1.includes(id)),
      // The trial dir name is the trial_id; keep it local. The maintainer
      // resolves the label to its retained dir with trialLabel().
      reproduce: `npm run trial -- --collect <retained trial dir for ${trial.label}>`,
    };
  });

  const plannedTotal = plan.slots.length;
  const plannedEvents = journal.filter((e) => e.kind === "planned");
  const journalPlanned = plannedEvents.length;
  const planDigests = [
    ...new Set(
      plannedEvents
        .map((e) => (e as unknown as { plan_digest?: string }).plan_digest)
        .filter((d): d is string => typeof d === "string"),
    ),
  ];
  const startedTotal = cells.reduce((n, c) => n + c.started, 0);
  const judgedTotal = cells.reduce((n, c) => n + c.judged, 0);
  const invalidTotal = cells.reduce((n, c) => n + c.invalid.length, 0);
  const unstartedTotal = cells.reduce((n, c) => n + c.unstarted, 0);
  const notes: string[] = [];
  // A torn or edited journal is reported, never silently tolerated. The
  // error strings can embed journal-supplied text (e.g. an unknown kind),
  // so strip control characters and bound the length before emitting.
  for (const e of journalRead.errors) {
    // eslint-disable-next-line no-control-regex
    notes.push(`journal integrity: ${e.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 200)}`);
  }
  if (journalPlanned > 1) {
    notes.push(`${journalPlanned} planned events — the plan was regenerated; the latest entry is the active plan`);
  }
  // Trials may have executed under any journaled plan revision, not just
  // the latest — a digest that differs from the committed plan anywhere
  // in the journaled history means part of the batch ran under bytes the
  // committed plan no longer shows.
  const otherDigests = planDigests.filter((d) => d !== plan.plan_digest);
  if (otherDigests.length > 0) {
    notes.push(
      `${otherDigests.length} earlier journaled plan digest(s) differ from the committed plan ${safeDigest(plan.plan_digest).slice(0, 15)}… (${otherDigests.map((d) => safeDigest(d).slice(0, 15) + "…").join(", ")}) — trials may have executed under an earlier revision; its bytes live in git history`,
    );
  }
  if (extras.length > 0) {
    notes.push(`${extras.length} trial(s) not bound to any plan slot (diagnostic or ad-hoc attempts)`);
  }
  const ambiguous = trials.filter((t) => t.arm_candidates > 1).length;
  if (ambiguous > 0) {
    notes.push(`${ambiguous} trial(s) match multiple arms on runtime+model — only journal-bound ones enter cells`);
  }
  const judgedWithErrors = bound.filter(
    (t) => ["pass", "fail", "timeout-with-grade"].includes(t.judgment) && t.error_kinds.length > 0,
  );
  if (judgedWithErrors.length > 0) {
    notes.push(
      `${judgedWithErrors.length} judged trial(s) also carry error entries (${[...new Set(judgedWithErrors.flatMap((t) => t.error_kinds))].join(", ")}) — the retained verdict stands`,
    );
  }

  // When the journal recorded launches, reconcile against it for real:
  // every journaled slot should have a bound trial, and every bound trial
  // should be journaled. A mismatch means the ledger and the retained
  // records disagree — that is reported, not smoothed over. With no
  // launch entries the binding fell back to the id-suffix heuristic and
  // this cross-check is not applicable — the report says which ran.
  const bindingSource = journalBindings.size > 0 ? "journal" : "heuristic";
  let journalConsistent = true;
  if (journalBindings.size > 0) {
    const journaledSlots = new Set(journalBindings.values());
    const boundSlots = new Set(bound.map((t) => t.slot_id));
    const unjournaled = bound.filter((t) => !journalBindings.has(t.trial_id));
    const missing = [...journaledSlots].filter((s) => !boundSlots.has(s));
    const orphanJournaled = extras.filter((t) => journalBindings.has(t.trial_id));
    if (unjournaled.length > 0) {
      journalConsistent = false;
      notes.push(`${unjournaled.length} bound trial(s) have no launched/replacement journal entry`);
    }
    if (missing.length > 0) {
      journalConsistent = false;
      notes.push(`${missing.length} journaled slot(s) have no bound trial record: ${missing.map((s) => safeId(s)).join(", ")}`);
    }
    if (orphanJournaled.length > 0) {
      journalConsistent = false;
      notes.push(`${orphanJournaled.length} journaled trial(s) reference slots absent from the active plan`);
    }
  } else {
    notes.push(
      "the journal has no launched/replacement entries — slots were bound by trial-id suffix and arm heuristic, so no ledger↔records cross-check ran",
    );
  }
  // Two trials bound to the same slot are legitimate only when a
  // replacement journal entry explains the second binding; a silent
  // duplicate makes the slot's denominator ambiguous.
  const perSlot = new Map<string, number>();
  for (const t of bound) perSlot.set(t.slot_id!, (perSlot.get(t.slot_id!) ?? 0) + 1);
  const crowded = [...perSlot.entries()].filter(([, n]) => n > 1).map(([s]) => s);
  const journaledDup = new Set(
    journal
      .filter((e) => e.kind === "replacement" && typeof e["slot_id"] === "string")
      .map((e) => e["slot_id"] as string),
  );
  const unexplainedDup = crowded.filter((s) => !journaledDup.has(s));
  if (unexplainedDup.length > 0) {
    journalConsistent = false;
    notes.push(
      `${unexplainedDup.length} slot(s) have multiple bound trials with no replacement entry: ${unexplainedDup.map((s) => safeId(s)).join(", ")}`,
    );
  }

  const consistent =
    journalRead.ok &&
    journalConsistent &&
    startedTotal + unstartedTotal === plannedTotal &&
    judgedTotal + invalidTotal === bound.length;

  const models = config.configurations.map((arm) => {
    const inArm = bound.filter((t) => t.arm === arm.id);
    return {
      arm: arm.id,
      requested: arm.model,
      resolved: [...new Set(inArm.map((t) => t.model_resolved))],
      fallback: inArm.some((t) => t.model_fallback === true),
    };
  });
  const anyAbsent = cells.some((c) => c.cost.some((k) => k.kind === "absent" && k.count > 0));

  return {
    experiment: config.name,
    plan_digest: plan.plan_digest,
    config_digest: plan.config_digest,
    generated_from: {
      plan: reportPath(root, planPath),
      journal: existsSync(journalPath) ? reportPath(root, journalPath) : "(none)",
      trials_root: reportPath(root, trialsRoot),
      retention_dir: config.retention.dir,
      findings: options.findingsPath !== undefined && findings !== null
        ? reportPath(root, options.findingsPath)
        : null,
    },
    reconciliation: {
      planned: plannedTotal,
      journal_planned_events: journalPlanned,
      plan_digests: planDigests,
      started: startedTotal,
      judged: judgedTotal,
      invalid: invalidTotal,
      unstarted: unstartedTotal,
      extras: extras.length,
      binding: bindingSource,
      consistent,
      notes,
    },
    cells,
    extras: extras.map((t) => ({ trial_label: t.label, case: t.case, arm: t.arm, judgment: t.judgment })),
    findings: findingsReport,
    grade_history: bound.map((t) => ({
      trial_label: t.label,
      grades: t.grades.map((g) => ({
        seq: g.seq,
        outcome: g.outcome,
        grader_tree_digest: g.grader_tree_digest,
        submission_digest: g.submission_digest,
      })),
    })),
    unfound_findings: unfound,
    recommendations: findings?.recommendations ?? {},
    confounds: plan.confounds,
    visibility_limitations: plan.visibility_limitations,
    models,
    cost_coverage_note: anyAbsent
      ? "cost is absent on at least one judged trial — totals exclude unknowns rather than estimating zero"
      : "cost observed on every judged trial",
  };
}

// ------------------------------------------------------------ rendering ----

const shortDigest = (d: string): string => (d.startsWith("sha256:") ? `sha256:${d.slice(7, 15)}…` : d);

function ms(msValue: number | null): string {
  if (msValue === null) return "—";
  return msValue >= 60_000 ? `${(msValue / 60_000).toFixed(1)} min` : `${Math.round(msValue / 1000)} s`;
}

/** Renders the sanitized markdown report — allow-listed fields only. */
export function renderReportMarkdown(report: ExperimentReport): string {
  const lines: string[] = [];
  const r = report.reconciliation;
  lines.push(`# ${report.experiment} — pilot report`, "");
  lines.push(
    `Generated deterministically from the frozen plan, the journal, and retained trial`,
    `evidence — no model or API call is made by this report. Grade verdicts are`,
    `checked against the digest-attested report files in each trial's`,
    `\`evidence-manifest.json\`; the mutable \`trial.json\` is never trusted alone.`,
    `Only opaque trial labels appear here; retained artifacts stay under`,
    `\`${report.generated_from.trials_root}\`.`,
    "",
    "- Plan: `" + report.generated_from.plan + "` `" + shortDigest(report.plan_digest) + "`",
    "- Config digest: `" + shortDigest(report.config_digest) + "`",
    "- Journal: `" + report.generated_from.journal + "`",
    ...(report.generated_from.findings !== null
      ? ["- Findings: `" + report.generated_from.findings + "` (maintainer-authored)"]
      : []),
    "",
    "## Reconciliation",
    "",
    `| planned | started | judged | invalid | unstarted | extras | journal planned events |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
    `| ${r.planned} | ${r.started} | ${r.judged} | ${r.invalid} | ${r.unstarted} | ${r.extras} | ${r.journal_planned_events} |`,
    "",
    `Committed plan digest: \`${report.plan_digest}\`; journaled digests: ${r.plan_digests.length === 0 ? "none" : r.plan_digests.map((d) => `\`${d.slice(0, 15)}…\``).join(", ")}.`,
    "",
    `Slot binding: **${r.binding}**${
      r.binding === "heuristic"
        ? " — the journal recorded no launched/replacement entries, so trial→slot binding used the id-suffix/arm heuristic and no ledger cross-check ran"
        : " — every bound trial and journaled slot was cross-checked against launched/replacement entries"
    }.`,
    r.consistent
      ? `Reconciliation checks passed: the journal parses cleanly${r.binding === "journal" ? ", the launched/replacement ledger and bound records agree" : ""}, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).`
      : "**Reconciliation problems detected** — inspect the trial root and the notes below before trusting this table.",
    ...r.notes.map((n) => `- ${n}`),
    "",
    "## Outcomes by case × configuration",
    "",
    "| case | arm | judged | pass | fail | timed-out judged | invalid | label |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const c of report.cells) {
    lines.push(
      `| ${c.case} | ${c.arm} | ${c.judged} | ${c.passed} | ${c.failed} | ${c.timed_out_judged} | ${c.invalid.length} | ${c.label} |`,
    );
  }
  const withInvalid = report.cells.filter((c) => c.invalid.length > 0);
  if (withInvalid.length > 0) {
    lines.push("", "Excluded (non-judged) attempts — never in the pass denominator:", "");
    for (const c of withInvalid) {
      for (const inv of c.invalid) lines.push(`- ${c.case} × ${c.arm}: \`${inv.trial_label}\` — ${inv.reason}`);
    }
  }
  if (report.extras.length > 0) {
    lines.push("", "Trials not bound to a plan slot (diagnostic/ad-hoc):", "");
    for (const e of report.extras) lines.push(`- \`${e.trial_label}\` — ${e.case} × ${e.arm ?? "?"}, ${e.judgment}`);
  }

  lines.push("", "## Per-invariant outcomes", "");
  for (const c of report.cells) {
    if (c.invariants.length === 0) continue;
    lines.push(`### ${c.case} × ${c.arm}`, "", "| invariant | passed / judged | description |", "| --- | --- | --- |");
    for (const i of c.invariants) {
      lines.push(`| ${i.id} | ${i.passed}/${i.judged} | ${i.description ?? "—"} |`);
    }
    lines.push("");
  }

  lines.push("## Usage, cost and time coverage", "");
  lines.push("| case | arm | usage observed | input tokens | output tokens | cost | execution time |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const c of report.cells) {
    const cost = c.cost.length === 0 ? "—" : c.cost.map((k) => `${k.kind}×${k.count}`).join(", ");
    const durs = c.durations_ms.filter((d): d is number => d !== null);
    const dur = durs.length === 0 ? "—" : `${ms(Math.min(...durs))}–${ms(Math.max(...durs))}`;
    const observed =
      c.usage.trials_partial === 0
        ? `${c.usage.trials_observed}/${c.judged}`
        : `${c.usage.trials_observed}/${c.judged} (${c.usage.trials_partial} partial)`;
    lines.push(
      `| ${c.case} | ${c.arm} | ${observed} | ${c.usage.input_tokens?.toLocaleString("en-US") ?? "unknown"} | ${c.usage.output_tokens?.toLocaleString("en-US") ?? "unknown"} | ${cost} | ${dur} |`,
    );
  }
  lines.push("", report.cost_coverage_note + ".", "");
  lines.push(
    "Usage totals sum the fields each observed trial reports — a trial that",
    "recorded input tokens but no output tokens still contributes its input,",
    "and is counted under `(N partial)` in the coverage column.",
    "",
  );

  lines.push("## Models and confounds", "");
  for (const m of report.models) {
    lines.push(
      `- ${m.arm}: requested \`${m.requested ?? "?"}\`, resolved ${m.resolved.map((x) => `\`${x ?? "unobserved"}\``).join(", ")}${m.fallback ? " — **fallback observed**" : ""}`,
    );
  }
  lines.push("");
  for (const c of report.confounds) lines.push(`- confound: ${c}`);
  lines.push(`- visibility: ${report.visibility_limitations}`, "");

  const multiGraded = report.grade_history.filter(
    (h) => h.grades.length > 1 || new Set(h.grades.map((g) => g.grader_tree_digest)).size > 1,
  );
  if (multiGraded.length > 0) {
    lines.push(
      "## Grade history",
      "",
      "Trials judged more than once (replays or corrected graders). The t1",
      "verdict judges; every later verdict is retained with its grader",
      "identity — neither is silently replaced.",
      "",
      "| trial | seq | outcome | grader | submission |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const h of multiGraded) {
      for (const g of h.grades) {
        lines.push(
          `| \`${h.trial_label}\` | ${g.seq} | ${g.outcome} | \`${shortDigest(g.grader_tree_digest)}\` | \`${shortDigest(g.submission_digest)}\` |`,
        );
      }
    }
    lines.push("");
  }

  if (report.findings.length > 0 || report.unfound_findings.length > 0) {
    lines.push("## Failure analysis", "");
    for (const f of report.findings) {
      lines.push(
        `### \`${f.trial_label}\` — ${f.category}${f.stale ? " (stale finding)" : ""}`,
        "",
        `- invariants: ${f.invariants.join(", ") || "none named"}; failed at grade 1: ${f.failed_invariants_t1.join(", ") || "none"}`,
        `- reproduce: \`${f.reproduce}\` (regrades the frozen submission; no model call)`,
        "",
        f.note,
        "",
      );
    }
    for (const id of report.unfound_findings) {
      lines.push(`- finding references unknown trial \`${id}\` — ignored`);
    }
    lines.push("");
  }

  if (Object.keys(report.recommendations).length > 0) {
    lines.push("## Recommendations", "");
    for (const [slug, rec] of Object.entries(report.recommendations)) {
      lines.push(`- **${slug}** — ${rec.label}: ${rec.note}`);
    }
    lines.push("");
  }

  lines.push(
    "## Reading this report",
    "",
    "- `judged` counts trials with a retained pass/fail grade; infrastructure,",
    "  malformed, and ungraded attempts are listed under *invalid* and never",
    "  enter the denominator. `timeout-with-grade` is a judged outcome the",
    "  agent produced before the bound expired — it is reported separately.",
    "- Three repetitions are exploratory: the labels describe this sample,",
    "  not a stable population pass rate.",
    "- Grader identity: each grade entry binds a `grader_tree_digest`; reports",
    "  produced under different grader versions are never merged into one",
    "  judgment — a corrected grader retains both verdicts.",
    "- Reproduction: `npm run trial -- --collect <trial-dir>` regrades the",
    "  frozen submission without any model call. Trial dirs are named by",
    "  trial id, which stays local; a maintainer maps a label back to its",
    "  dir by recomputing `trialLabel(<trial id>)` over the retained dirs.",
    "",
    "## Export and adaptation notes",
    "",
    "- Inputs: the agent sees `cases/<slug>/workspace/` plus the case TASK.md",
    "  verbatim; `grader/`, `controls/`, `provenance.md` and `case.json` are",
    "  maintainer-only and never enter the agent workspace.",
    "- Commands: `npm ci` (Node 24, TypeScript), then `npm run trial --",
    "  --config <trial-config> --case <slug> --trial <id> --out <dir>",
    "  --execute` per slot; `--collect <dir>` regrades without a model call.",
    "  Runtime is `yuurei` (version pinned in the plan) driving the declared",
    "  agent CLI.",
    "- Expected runtime/cost: see the usage/time table — per-slot token and",
    "  duration ranges are recorded per case; cost coverage is explicit",
    "  (`absent` means the auth mechanism reports no cost, not zero spend).",
    "- Credentials: the arm's `credential_bridge`/`forward_env` declaration",
    "  names the mechanism (e.g. a codex auth-file bridge copies",
    "  `~/.codex/auth.json` into the cell and scrubs it on exit). Values are",
    "  never stored; the operator must hold the underlying account.",
    "- Retention/shareability: retained trial dirs contain no credentials",
    "  and the cell's seeded workspace is scrubbed after submission freeze;",
    "  yuurei isolation covers configuration/environment, not same-user",
    "  filesystem access — see the visibility note above.",
    "- Format: this record claims no compliance with any external",
    "  competition or benchmark format; check the target's released",
    "  instructions before adapting it.",
    "",
  );
  return `${lines.join("\n")}\n`;
}
