import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { gradeWorkspace } from "./lib/grade.js";
import { cacheDir, repoRoot } from "./lib/paths.js";
import {
  loadSelectionManifest,
  selectionManifestPath,
  type ManifestTask,
} from "./lib/submission-manifest.js";
import {
  copyTree,
  readJsonFile,
  sanitizeTree,
  sha256Digest,
  treeDigest,
  writeJson,
  writeSha256sums,
} from "./lib/submission-pack.js";

interface ArmInfo {
  runtime: { id: string; version: string | null };
  model: { requested: string; resolved: string | null };
}

const ARM_INFO: Record<string, ArmInfo> = {
  "claude-opus-5-5": {
    runtime: { id: "claude-code", version: "2.1.314 (Claude Code)" },
    model: { requested: "claude-opus-5-5", resolved: "claude-opus-5-5" },
  },
  "opus-5-5": {
    runtime: { id: "claude-code", version: "2.1.314 (Claude Code)" },
    model: { requested: "claude-opus-5-5", resolved: "claude-opus-5-5" },
  },
  "pilot-12-codex": {
    runtime: { id: "codex", version: "codex-cli 0.165.0" },
    model: { requested: "gpt-6-sol", resolved: null },
  },
  "frontier-b": {
    runtime: { id: "codex", version: "codex-cli 0.166.0" },
    model: { requested: "gpt-6-sol", resolved: null },
  },
};

interface BundleTrialData {
  submission_digest: string | undefined;
  outcome: string;
  failed_invariants: string[];
  invariants: { id: string; passed: boolean }[];
  grader_tree_digest: string | undefined;
  model: { requested: string; resolved: string | null } | undefined;
  runtime: { id: string; version: string | null } | undefined;
}

function gitArchiveCase(root: string, commit: string, slug: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", root, "archive", commit, `cases/${slug}`], { maxBuffer: 256 * 1024 * 1024 });
  execFileSync("tar", ["-x", "-C", dest], { input: archive });
}

function verifyDigests(caseDir: string, task: ManifestTask): string[] {
  const problems: string[] = [];
  const actual: [string, string, string][] = [
    ["task_sha256", sha256Digest(readFileSync(path.join(caseDir, "task.md"))), task.task_sha256],
    ["workspace_tree_digest", treeDigest(path.join(caseDir, "workspace")), task.workspace_tree_digest],
    ["grader_tree_digest", treeDigest(path.join(caseDir, "grader")), task.grader_tree_digest],
    ["controls_tree_digest", treeDigest(path.join(caseDir, "controls")), task.controls_tree_digest],
  ];
  for (const [field, got, want] of actual) {
    if (got !== want) problems.push(`${task.slug}: ${field} is ${got}, manifest records ${want}`);
  }
  return problems;
}

/**
 * Reads the recorded trial data out of a maintainer-local evidence bundle.
 * Two layouts are supported: yuurei-export bundles (trials/<slot>/trial.json +
 * grades/*.json) and the older sanitized packages (manifest.json at root).
 */
function readBundleTrial(bundleDir: string, slot: string): BundleTrialData {
  const trialJson = path.join(bundleDir, "trials", slot, "trial.json");
  if (existsSync(trialJson)) {
    const trial = readJsonFile<{
      submission?: { digest?: string };
      grades?: { outcome: string; report_file: string; grader_tree_digest?: string }[];
      realized?: { model?: { requested: string; resolved: string | null }; runtime?: { id: string; version: string } };
    }>(trialJson);
    const grade = trial.grades?.[trial.grades.length - 1];
    const gradeFile = grade === undefined ? undefined : path.join(bundleDir, "trials", slot, grade.report_file);
    const report =
      gradeFile !== undefined && existsSync(gradeFile)
        ? readJsonFile<{ outcome: string; invariants: { id: string; passed: boolean }[] }>(gradeFile)
        : undefined;
    const invariants = report?.invariants ?? [];
    return {
      submission_digest: trial.submission?.digest,
      outcome: grade?.outcome ?? "unknown",
      invariants: invariants.map((i) => ({ id: i.id, passed: i.passed })),
      failed_invariants: invariants.filter((i) => !i.passed).map((i) => i.id),
      grader_tree_digest: grade?.grader_tree_digest,
      model: trial.realized?.model === undefined ? undefined : { requested: trial.realized.model.requested, resolved: trial.realized.model.resolved },
      runtime: trial.realized?.runtime === undefined ? undefined : { id: trial.realized.runtime.id, version: trial.realized.runtime.version },
    };
  }
  const manifestPath = path.join(bundleDir, "manifest.json");
  const manifest = readJsonFile<{ trials: { slot: string; submission_digest?: string; grades?: { outcome: string; failed_invariants?: string[]; invariants?: { id: string; passed: boolean }[]; grader_tree_digest?: string }[]; model?: { requested: string; resolved: string | null }; runtime?: { id: string; version: string } }[] }>(manifestPath);
  const trial = manifest.trials.find((t) => t.slot === slot);
  if (trial === undefined) throw new Error(`bundle ${bundleDir} has no trial ${slot}`);
  const grade = trial.grades?.[trial.grades.length - 1];
  return {
    submission_digest: trial.submission_digest,
    outcome: grade?.outcome ?? "unknown",
    invariants: grade?.invariants ?? [],
    failed_invariants: grade?.failed_invariants ?? (grade?.invariants ?? []).filter((i) => !i.passed).map((i) => i.id),
    grader_tree_digest: grade?.grader_tree_digest,
    model: trial.model === undefined ? undefined : { requested: trial.model.requested, resolved: trial.model.resolved },
    runtime: trial.runtime === undefined ? undefined : { id: trial.runtime.id, version: trial.runtime.version },
  };
}

interface ControlExpectation {
  expect: "pass" | "fail";
  outcome: string;
  failed_invariants: string[];
}

/** Grades every declared control under the materialized (frozen-commit) case tree. */
function runControls(materializedRoot: string, slug: string): Record<string, ControlExpectation> {
  const caseManifest = readJsonFile<{
    controls?: { positive?: string; negative?: string; alternative?: string; singleDefects?: Record<string, string> };
    workspaceDir: string;
  }>(path.join(materializedRoot, "cases", slug, "case.json"));
  const controls = caseManifest.controls ?? {};
  const overlays: { name: string; expect: "pass" | "fail"; overlay: string }[] = [];
  if (controls.positive !== undefined) overlays.push({ name: path.basename(controls.positive), expect: "pass", overlay: controls.positive });
  if (controls.alternative !== undefined) overlays.push({ name: path.basename(controls.alternative), expect: "pass", overlay: controls.alternative });
  if (controls.negative !== undefined) overlays.push({ name: path.basename(controls.negative), expect: "fail", overlay: controls.negative });
  for (const overlay of Object.values(controls.singleDefects ?? {})) {
    overlays.push({ name: path.basename(overlay), expect: "fail", overlay });
  }
  overlays.sort((a, b) => a.name.localeCompare(b.name));

  const expectations: Record<string, ControlExpectation> = {};
  const workspace = path.join(materializedRoot, "cases", slug, caseManifest.workspaceDir);
  for (const control of overlays) {
    const stage = mkdtempSync(path.join(os.tmpdir(), `stage-control-${slug}-`));
    // Overlay-merge, not replace: the control adds/replaces files on top of
    // the starter workspace (same as scripts/run-controls.ts).
    cpSync(workspace, stage, { recursive: true });
    cpSync(path.join(materializedRoot, "cases", slug, control.overlay), stage, { recursive: true });
    const report = gradeWorkspace(slug, stage, { root: materializedRoot, cacheDir: cacheDir(repoRoot()) });
    const failed = report.invariants.filter((i) => !i.passed).map((i) => i.id);
    expectations[control.name] = { expect: control.expect, outcome: report.outcome, failed_invariants: failed };
    const verdict = report.outcome === control.expect ? "ok" : "MISMATCH";
    process.stdout.write(`  ${slug}: control ${control.name} -> ${report.outcome} (${verdict})\n`);
    rmSync(stage, { recursive: true, force: true });
  }
  return expectations;
}

function stageTask(root: string, submissionDir: string, task: ManifestTask, evidenceRoot: string, runControlGrades: boolean): string[] {
  const problems: string[] = [];
  const scratch = mkdtempSync(path.join(os.tmpdir(), `stage-${task.slug}-`));
  gitArchiveCase(root, task.source_commit, task.slug, scratch);
  const caseDir = path.join(scratch, "cases", task.slug);
  problems.push(...verifyDigests(caseDir, task));

  const dest = path.join(submissionDir, "tasks", task.slug);
  // Carry forward a previously recorded EXPECTATIONS.json when control
  // grading is skipped — the staged tree must always ship one.
  const expectationsFile = path.join(dest, "controls", "EXPECTATIONS.json");
  const priorExpectations = !runControlGrades && existsSync(expectationsFile)
    ? readFileSync(expectationsFile)
    : undefined;
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });

  // task/ = the starter repo, exactly what the evaluated agent's workspace
  // started from; the task statement sits beside it at TASK.md.
  copyTree(path.join(caseDir, "workspace"), path.join(dest, "task"));
  const taskSanitize = sanitizeTree(path.join(dest, "task"));
  copyTree(path.join(caseDir, "task.md"), path.join(dest, "TASK.md"));
  copyTree(path.join(caseDir, "grader"), path.join(dest, "grader"));
  copyTree(path.join(caseDir, "controls"), path.join(dest, "controls"));
  for (const doc of ["README.md", "requirements.md", "validation.md"]) {
    if (existsSync(path.join(caseDir, doc))) {
      copyTree(path.join(caseDir, doc), path.join(dest, "docs", doc));
    }
  }

  if (runControlGrades) {
    const expectations = runControls(path.dirname(path.dirname(caseDir)), task.slug);
    writeJson(expectationsFile, {
      schema_version: 1,
      case: task.slug,
      note: "Recorded by staging: each control overlay was staged over task/ and graded by the packaged (frozen) grader. `expect` is the declared role; `outcome`/`failed_invariants` are the observed verdicts.",
      controls: expectations,
    });
  } else if (priorExpectations !== undefined) {
    writeFileSync(expectationsFile, priorExpectations);
  } else {
    problems.push(`${task.slug}: --skip-control-runs but no prior controls/EXPECTATIONS.json to carry forward`);
  }

  // Evidence: frozen submissions, recorded verdicts, integrity manifest.
  const evidenceDir = path.join(dest, "evidence");
  const bundleDir = path.join(evidenceRoot, task.evidence.bundle_dir);
  if (!existsSync(bundleDir)) {
    problems.push(`${task.slug}: evidence bundle not found at <evidence-root>/${task.evidence.bundle_dir}`);
    return problems;
  }
  const manifestTrials: unknown[] = [];
  for (const trial of task.evidence.trials) {
    const src = path.join(bundleDir, "trials", trial.slot, "submission");
    if (!existsSync(src)) {
      problems.push(`${task.slug}: frozen submission missing for ${trial.slot}`);
      continue;
    }
    const data = readBundleTrial(bundleDir, trial.slot);
    const preDigest = treeDigest(src);
    if (data.submission_digest !== undefined && data.submission_digest !== preDigest) {
      problems.push(`${task.slug}: ${trial.slot} bundle submission digest ${preDigest} != recorded ${data.submission_digest}`);
      continue;
    }
    const stagedSub = path.join(evidenceDir, "submissions", trial.slot);
    copyTree(src, stagedSub);
    const sanitized = sanitizeTree(stagedSub);
    const stagedDigest = treeDigest(stagedSub);
    const arm = ARM_INFO[trial.arm];
    const invariants =
      data.invariants.length > 0
        ? data.invariants
        : buildInvariantList(materializedInvariantIds(caseDir), data.failed_invariants);
    writeJson(path.join(evidenceDir, "verdicts", `${trial.slot}.json`), {
      schema_version: 1,
      case_id: task.slug,
      mode: "A",
      outcome: data.outcome,
      invariants,
      source: "recorded",
      note: "Sanitized verdict extracted from the retained grade report; harness paths and run records stay in the maintainer-local bundle.",
    });
    if (data.outcome !== trial.outcome) {
      problems.push(`${task.slug}: ${trial.slot} recorded outcome ${data.outcome} != manifest ${trial.outcome}`);
    }
    const actualFailed = data.failed_invariants.slice().sort();
    if (JSON.stringify(actualFailed) !== JSON.stringify(trial.failed_invariants.slice().sort())) {
      problems.push(`${task.slug}: ${trial.slot} recorded failed invariants ${actualFailed} != manifest ${trial.failed_invariants}`);
    }
    manifestTrials.push({
      slot: trial.slot,
      label: trial.label,
      arm: trial.arm,
      role: trial.role,
      runtime: data.runtime ?? arm?.runtime ?? null,
      model: data.model ?? arm?.model ?? null,
      recorded_submission_digest: data.submission_digest ?? null,
      staged_submission_digest: stagedDigest,
      sanitized: [...sanitized.removed],
      recorded_grader_tree_digest: data.grader_tree_digest ?? null,
      outcome: data.outcome,
      failed_invariants: actualFailed,
      verdict_file: `verdicts/${trial.slot}.json`,
      submission_dir: `submissions/${trial.slot}`,
    });
  }

  writeJson(path.join(evidenceDir, "MANIFEST.json"), {
    schema_version: 1,
    case: task.slug,
    generated_by: "npm run stage:submission",
    source_commit: task.source_commit,
    task_sha256: task.task_sha256,
    workspace_tree_digest: task.workspace_tree_digest,
    grader_tree_digest: task.grader_tree_digest,
    controls_tree_digest: task.controls_tree_digest,
    task_tree_sanitized: taskSanitize.removed,
    evidence: {
      batch: task.evidence.batch,
      plan_digest: task.evidence.plan_digest,
      config_digest: task.evidence.config_digest,
      source_package_label: task.evidence.source_package_label,
      source_package_sha256: task.evidence.source_package_sha256,
      counterexample_note: task.evidence.counterexample_note ?? null,
      access: task.evidence.access,
      external_url: task.evidence.external_url,
      access_note: task.evidence.access_note,
    },
    trials: manifestTrials,
  });
  // The README is evidence content and must be covered by SHA256SUMS.
  writeEvidenceReadme(submissionDir, task);
  writeSha256sums(evidenceDir);
  rmSync(scratch, { recursive: true, force: true });
  return problems;
}

function materializedInvariantIds(caseDir: string): string[] {
  const manifest = readJsonFile<{ invariants?: { id: string }[] }>(path.join(caseDir, "case.json"));
  return (manifest.invariants ?? []).map((i) => i.id);
}

function buildInvariantList(allIds: string[], failed: string[]): { id: string; passed: boolean }[] {
  const failedSet = new Set(failed);
  return allIds.map((id) => ({ id, passed: !failedSet.has(id) }));
}

function writeEvidenceReadme(submissionDir: string, task: ManifestTask): void {
  const lines: string[] = [
    `# Evidence — ${task.slug}`,
    "",
    `Batch: ${task.evidence.batch}. Source package: ${task.evidence.source_package_label}.`,
    "",
    task.evidence.access_note,
    "",
    "Packaged submissions ship under `submissions/`; recorded verdicts under",
    "`verdicts/`. `MANIFEST.json` binds every trial to its recorded submission",
    "and grader digests plus the sanitization applied for sharing.",
    "",
    "## Verify",
    "",
    "```bash",
    `shasum -a 256 -c evidence/SHA256SUMS          # integrity of packaged evidence`,
    `../../tools/verify-evidence.sh ${task.slug}   # regrade every frozen submission`,
    "```",
    "",
    "## Trials",
    "",
    "| Slot | Label | Arm | Recorded outcome | Failed invariants |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const trial of task.evidence.trials) {
    lines.push(
      `| ${trial.slot} | ${trial.label} | ${trial.arm} | ${trial.outcome} | ${trial.failed_invariants.join(", ") || "—"} |`,
    );
  }
  lines.push("", `Mechanism: ${task.failure_mechanism}`, "");
  writeFileSync(path.join(submissionDir, "tasks", task.slug, "evidence", "README.md"), lines.join("\n"), "utf8");
}

function main(argv: readonly string[]): number {
  const args = parseArgs(argv, ["skip-control-runs"]);
  const root = repoRoot();
  const submissionDir = args.options.get("dir") ?? path.join(root, "submission");
  const evidenceRoot = args.options.get("evidence-root");
  const runControlGrades = !args.flags.has("skip-control-runs");
  const only = args.options.get("case");

  if (evidenceRoot === undefined) {
    process.stderr.write(
      "usage: stage-submission [--dir submission] --evidence-root DIR [--case slug] [--skip-control-runs]\n" +
        "  --evidence-root: maintainer-local directory holding the evidence bundles\n" +
        "    named by manifest evidence.bundle_dir (e.g. frontier-24-i179/, frontier-6-rdpi/, …)\n",
    );
    return 2;
  }

  const { manifest, problems: manifestProblems } = loadSelectionManifest(selectionManifestPath(submissionDir));
  if (manifest === undefined) {
    for (const problem of manifestProblems) process.stderr.write(`${problem}\n`);
    return 1;
  }

  const problems: string[] = [];
  for (const task of manifest.tasks) {
    if (only !== undefined && task.slug !== only) continue;
    process.stdout.write(`staging ${task.slug}…\n`);
    problems.push(...stageTask(root, submissionDir, task, path.resolve(evidenceRoot), runControlGrades));
  }

  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    process.stderr.write(`stage: ${problems.length} problem(s)\n`);
    return 1;
  }
  process.stdout.write("stage: ok\n");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
