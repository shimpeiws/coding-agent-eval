import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The versioned submission selection manifest (`submission/manifest.json`).
 * It is the authored, reviewable record of which five cases ship in the
 * package, which frozen bytes they came from, and which judged trials the
 * packaged evidence reproduces. `check:submission` validates the staged
 * trees against it; `stage:submission` regenerates the staged tree from it.
 */

export const SELECTION_SCHEMA_VERSION = 1;
export const SELECTED_TASK_COUNT = 5;

export type TrialRole = "observed-failure" | "counterexample";

export interface ManifestTrial {
  /** Frozen slot id, e.g. frontier-24-i179-<case>-<arm>-r1 or pilot-12-codex-<case>-r1. */
  slot: string;
  /** Opaque public label (trial-…) used by the admission matrix. */
  label: string;
  /** Arm identifier inside the batch (opus-5-5, frontier-b, claude-opus-5-5, pilot-12-codex). */
  arm: string;
  outcome: "pass" | "fail";
  failed_invariants: string[];
  role: TrialRole;
}

export interface ManifestEvidence {
  /** Frozen batch the trials were judged under. */
  batch: string;
  plan_digest: string | null;
  config_digest: string | null;
  /** Public evidence-package label, e.g. frontier-24-i179-evidence-v1. */
  source_package_label: string;
  /** sha256 of the maintainer-local source archive, when one is recorded. */
  source_package_sha256: string | null;
  /**
   * Maintainer-local bundle directory name resolved under the evidence root
   * passed to `stage:submission --evidence-root`. Not a host path.
   */
  bundle_dir: string;
  /** Reviewer access: "packaged-inline" (bytes ship in the ZIP) or "external-blocked". */
  access: "packaged-inline" | "external-blocked";
  external_url: string | null;
  access_note: string;
  /**
   * Required when no trial is a passing counterexample: names where the
   * passing counterexample lives instead (e.g. the packaged controls).
   */
  counterexample_note?: string;
  trials: ManifestTrial[];
}

export interface ManifestTask {
  slug: string;
  /** Commit the staged task/grader/controls bytes are taken from. */
  source_commit: string;
  task_sha256: string;
  workspace_tree_digest: string;
  grader_tree_digest: string;
  controls_tree_digest: string;
  /** One-line description of the observed mechanism this case contributes. */
  failure_mechanism: string;
  evidence: ManifestEvidence;
}

export interface SelectionManifest {
  schema_version: number;
  package: string;
  selection: string;
  selected_on: string;
  admission_source: string;
  tasks: ManifestTask[];
}

const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expect(cond: boolean, problem: string, problems: string[]): void {
  if (!cond) problems.push(problem);
}

function validateTrial(value: unknown, where: string, problems: string[]): void {
  if (!isRecord(value)) {
    problems.push(`${where}: not an object`);
    return;
  }
  const t = value;
  expect(typeof t.slot === "string" && t.slot.length > 0, `${where}: slot missing`, problems);
  expect(typeof t.label === "string" && /^trial-[0-9a-f]{12}$/.test(t.label), `${where}: label must be trial-<12 hex>`, problems);
  expect(typeof t.arm === "string" && t.arm.length > 0, `${where}: arm missing`, problems);
  expect(t.outcome === "pass" || t.outcome === "fail", `${where}: outcome must be pass|fail`, problems);
  expect(
    Array.isArray(t.failed_invariants) && t.failed_invariants.every((v) => typeof v === "string" && /^INV-\d+$/.test(v)),
    `${where}: failed_invariants must be INV-* strings`,
    problems,
  );
  expect(t.role === "observed-failure" || t.role === "counterexample", `${where}: bad role`, problems);
  if (t.outcome === "fail") {
    expect(
      Array.isArray(t.failed_invariants) && t.failed_invariants.length > 0,
      `${where}: failing trial must name failed invariants`,
      problems,
    );
    expect(t.role === "observed-failure", `${where}: failing trial must be role observed-failure`, problems);
  }
  if (t.outcome === "pass") {
    expect(
      Array.isArray(t.failed_invariants) && t.failed_invariants.length === 0,
      `${where}: passing trial must have empty failed_invariants`,
      problems,
    );
    expect(t.role === "counterexample", `${where}: passing trial must be role counterexample`, problems);
  }
}

function validateEvidence(value: unknown, where: string, problems: string[]): void {
  if (!isRecord(value)) {
    problems.push(`${where}: not an object`);
    return;
  }
  const e = value;
  expect(typeof e.batch === "string" && e.batch.length > 0, `${where}: batch missing`, problems);
  expect(
    e.plan_digest === null || (typeof e.plan_digest === "string" && SHA256_DIGEST.test(e.plan_digest)),
    `${where}: plan_digest must be sha256:… or null`,
    problems,
  );
  expect(
    e.config_digest === null || (typeof e.config_digest === "string" && SHA256_DIGEST.test(e.config_digest)),
    `${where}: config_digest must be sha256:… or null`,
    problems,
  );
  expect(typeof e.source_package_label === "string", `${where}: source_package_label missing`, problems);
  expect(
    e.source_package_sha256 === null ||
      (typeof e.source_package_sha256 === "string" && /^[0-9a-f]{64}$/.test(e.source_package_sha256)),
    `${where}: source_package_sha256 must be 64-hex or null`,
    problems,
  );
  expect(
    typeof e.bundle_dir === "string" && e.bundle_dir.length > 0 && !e.bundle_dir.startsWith("/") && !e.bundle_dir.includes(".."),
    `${where}: bundle_dir must be a relative directory name`,
    problems,
  );
  expect(e.access === "packaged-inline" || e.access === "external-blocked", `${where}: bad access`, problems);
  expect(e.external_url === null || typeof e.external_url === "string", `${where}: external_url must be string|null`, problems);
  expect(typeof e.access_note === "string", `${where}: access_note missing`, problems);
  expect(Array.isArray(e.trials) && e.trials.length > 0, `${where}: trials missing`, problems);
  if (Array.isArray(e.trials)) {
    e.trials.forEach((trial, i) => validateTrial(trial, `${where}.trials[${i}]`, problems));
    const failures = e.trials.filter((t) => isRecord(t) && t.outcome === "fail").length;
    expect(failures > 0, `${where}: every selected task needs at least one observed failure`, problems);
    const counterexamples = e.trials.filter((t) => isRecord(t) && t.outcome === "pass").length;
    expect(
      counterexamples > 0 || (typeof e.counterexample_note === "string" && e.counterexample_note.length > 0),
      `${where}: needs a passing counterexample trial or a counterexample_note naming where it lives`,
      problems,
    );
  }
}

export function validateSelectionManifest(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["manifest: not an object"];
  expect(value.schema_version === SELECTION_SCHEMA_VERSION, "manifest: schema_version must be 1", problems);
  expect(typeof value.package === "string", "manifest: package missing", problems);
  expect(typeof value.selection === "string", "manifest: selection missing", problems);
  expect(typeof value.selected_on === "string", "manifest: selected_on missing", problems);
  expect(typeof value.admission_source === "string", "manifest: admission_source missing", problems);
  expect(Array.isArray(value.tasks), "manifest: tasks must be an array", problems);
  if (Array.isArray(value.tasks)) {
    expect(
      value.tasks.length === SELECTED_TASK_COUNT,
      `manifest: exactly ${SELECTED_TASK_COUNT} tasks required, found ${value.tasks.length}`,
      problems,
    );
    const slugs = new Set<string>();
    value.tasks.forEach((task, i) => {
      const where = `manifest.tasks[${i}]`;
      if (!isRecord(task)) {
        problems.push(`${where}: not an object`);
        return;
      }
      expect(typeof task.slug === "string" && task.slug.length > 0, `${where}: slug missing`, problems);
      if (typeof task.slug === "string") {
        expect(!slugs.has(task.slug), `${where}: duplicate slug ${task.slug}`, problems);
        slugs.add(task.slug);
      }
      expect(
        typeof task.source_commit === "string" && /^[0-9a-f]{40}$/.test(task.source_commit),
        `${where}: source_commit must be a 40-hex commit`,
        problems,
      );
      for (const field of ["task_sha256", "workspace_tree_digest", "grader_tree_digest", "controls_tree_digest"] as const) {
        expect(
          typeof task[field] === "string" && SHA256_DIGEST.test(task[field] as string),
          `${where}: ${field} must be sha256:…`,
          problems,
        );
      }
      expect(typeof task.failure_mechanism === "string" && task.failure_mechanism.length > 0, `${where}: failure_mechanism missing`, problems);
      validateEvidence(task.evidence, `${where}.evidence`, problems);
    });
  }
  return problems;
}

export function loadSelectionManifest(file: string): { manifest: SelectionManifest | undefined; problems: string[] } {
  if (!existsSync(file)) return { manifest: undefined, problems: [`manifest not found: ${file}`] };
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { manifest: undefined, problems: [`manifest is not valid JSON: ${file}`] };
  }
  const problems = validateSelectionManifest(value);
  return { manifest: problems.length === 0 ? (value as SelectionManifest) : undefined, problems };
}

/** The canonical location of the selection manifest inside a package tree. */
export function selectionManifestPath(submissionDir: string): string {
  return path.join(submissionDir, "manifest.json");
}
