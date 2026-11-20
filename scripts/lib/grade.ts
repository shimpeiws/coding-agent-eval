import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { installOffline, run } from "./exec.js";
import { loadCase } from "./case-manifest.js";
import { cacheDir, caseDir, outDir, repoRoot, scratchDir, timestamp } from "./paths.js";
import {
  decodeGraderResult,
  type GraderResult,
  type InvariantResult,
  type OutcomeClass,
} from "./outcome.js";

export interface GradeOptions {
  root?: string;
  out?: string;
  label?: string;
  /**
   * npm cache directory for the offline installs. Omitted uses the sealed
   * `.eval-cache/npm`; pass `null` to use the ambient npm cache (`~/.npm`),
   * which a `npm ci`-warmed checkout already provides. Mirrors
   * `PrepareOptions.cacheDir` in case-actions.ts.
   */
  cacheDir?: string | null;
  /**
   * Wall-clock deadline (epoch ms) for the grading subprocesses. Each install
   * and the grader run receive the remaining budget as their timeout; an
   * already-expired deadline skips the subprocess entirely instead of running
   * unbounded — the recorded bound is enforced, not just declared.
   */
  deadlineEpochMs?: number;
}

export interface GradeReport {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: OutcomeClass;
  invariants: InvariantResult[];
  reasons: string[];
  harness: {
    submitted: string;
    scratch: string;
    scratch_removed: boolean;
    scratch_cleanup_error?: string;
    workspace_install_ok: boolean;
    grader_install_ok: boolean;
    grader_status: number;
    duration_ms: number;
    expected_invariants: string[];
  };
  report_path: string;
}

export type GraderResultRead =
  | { kind: "ok"; result: GraderResult }
  | { kind: "missing" }
  | { kind: "malformed"; reason: string };

export interface GradingInputs {
  workspaceInstallOk: boolean;
  graderInstallOk: boolean;
  graderRan: boolean;
  graderStatus: number;
  result: GraderResultRead;
}

export interface GradingClassification {
  outcome: OutcomeClass;
  reasons: string[];
}

export interface ExpectedJudgment {
  caseId: string;
  mode: string;
  invariants: string[];
}

export function validateGraderResult(result: GraderResult, expected: ExpectedJudgment): string | undefined {
  if (result.case_id !== expected.caseId) {
    return `grader result names case "${result.case_id}" but the harness requested "${expected.caseId}"`;
  }
  if (result.mode !== expected.mode) {
    return `grader result names mode "${result.mode}" but the harness requested "${expected.mode}"`;
  }
  if (result.outcome !== "pass" && result.outcome !== "fail") return undefined;
  const declared = result.invariants.map((invariant) => invariant.id);
  const unknown = declared.filter((id) => !expected.invariants.includes(id));
  if (unknown.length > 0) {
    return `grader result reports undeclared invariant(s): ${unknown.join(", ")}`;
  }
  const duplicated = declared.filter((id, index) => declared.indexOf(id) !== index);
  if (duplicated.length > 0) {
    return `grader result reports duplicate invariant(s): ${duplicated.join(", ")}`;
  }
  const missing = expected.invariants.filter((id) => !declared.includes(id));
  if (missing.length > 0) {
    return `grader result judged ${result.invariants.length} of ${expected.invariants.length} invariants; missing: ${missing.join(", ")}`;
  }
  if (result.outcome === "pass" && !result.invariants.every((invariant) => invariant.passed)) {
    const failed = result.invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
    return `grader result reports "pass" but invariant(s) failed: ${failed.join(", ")}`;
  }
  return undefined;
}

export function classifyGrading(inputs: GradingInputs): GradingClassification {
  const reasons: string[] = [];
  if (!inputs.workspaceInstallOk) reasons.push("workspace dependencies failed to install");
  if (!inputs.graderInstallOk) reasons.push("grader dependencies failed to install");
  if (!inputs.workspaceInstallOk || !inputs.graderInstallOk) {
    return { outcome: "environment_error", reasons };
  }

  switch (inputs.result.kind) {
    case "malformed":
      return { outcome: "grader_error", reasons: [...reasons, `grader result is invalid: ${inputs.result.reason}`] };
    case "missing": {
      const missing: string[] = [...reasons];
      if (!inputs.graderRan) {
        missing.push("grader command did not run");
      } else if (inputs.graderStatus !== 0) {
        missing.push(`grader command exited with status ${inputs.graderStatus}`);
      }
      missing.push("grader produced no result file");
      return { outcome: "grader_error", reasons: missing };
    }
    case "ok":
      return { outcome: inputs.result.result.outcome, reasons };
  }
}

/**
 * True when the outcome is a recorded judgment: the grader ran and produced a
 * verdict the report fully captures, so the grade scratch can be removed.
 * Error-class outcomes keep the scratch for diagnosis.
 */
export function isRecordedJudgment(outcome: OutcomeClass): boolean {
  return outcome === "pass" || outcome === "fail";
}

/** Writes the report via a sibling temp file + rename so a mid-write crash never leaves a torn report. */
function writeReport(file: string, report: GradeReport): void {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    renameSync(tmp, file);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

export function readGraderResult(file: string): GraderResultRead {
  if (!existsSync(file)) return { kind: "missing" };
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { kind: "malformed", reason: "grader result could not be read" };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: "malformed", reason: "grader result is not valid JSON" };
  }
  const decoded = decodeGraderResult(value);
  if (!decoded.ok) return { kind: "malformed", reason: decoded.reason };
  return { kind: "ok", result: decoded.result };
}

export function gradeWorkspace(slug: string, submittedDir: string, options: GradeOptions = {}): GradeReport {
  const root = options.root ?? repoRoot();
  const manifest = loadCase(slug, root);
  const startedAt = Date.now();
  const suffix = options.label === undefined ? timestamp() : `${options.label}-${timestamp()}`;
  const scratch = path.join(scratchDir(root), `${slug}-grade-${suffix}`);
  const repoDir = path.join(scratch, "repo");
  const graderDir = path.join(scratch, "grader");
  const resultPath = path.join(scratch, "grader-result.json");

  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  cpSync(submittedDir, repoDir, { recursive: true });
  cpSync(path.join(caseDir(slug, root), manifest.graderDir), graderDir, { recursive: true });

  const resolvedCache = options.cacheDir === undefined ? cacheDir(root) : (options.cacheDir ?? undefined);
  const deadline = options.deadlineEpochMs;
  const deadlineReason = "grading deadline (collect_timeout_ms) expired";
  // Remaining budget in ms, or undefined when unbounded. An expired deadline
  // yields a failed install/grader result without spawning anything.
  const remaining = (): number | undefined =>
    deadline === undefined ? undefined : Math.max(0, Math.floor(deadline - Date.now()));
  const expired = (): boolean => remaining() === 0;
  const expiredResult = (): { status: number; stdout: string; stderr: string; ok: false } => ({
    status: 1,
    stdout: "",
    stderr: `${deadlineReason}\n`,
    ok: false,
  });

  let graderRan = false;
  let graderStatus = -1;
  const graderReasons: string[] = [];

  const workspaceInstall = expired()
    ? expiredResult()
    : installOffline(repoDir, { cacheDir: resolvedCache, timeoutMs: remaining() });
  const graderInstall = expired()
    ? expiredResult()
    : installOffline(graderDir, { cacheDir: resolvedCache, timeoutMs: remaining() });
  if (expired()) graderReasons.push(deadlineReason);

  if (workspaceInstall.ok && graderInstall.ok && !expired()) {
    const [command, ...args] = manifest.graderCmd;
    if (command === undefined) {
      graderReasons.push("case manifest declares no grader command");
    } else {
      graderRan = true;
      const budget = remaining();
      const graderRun = run(command, args, {
        cwd: graderDir,
        env: {
          EVAL_WORKSPACE_DIR: repoDir,
          EVAL_RESULT_PATH: resultPath,
          EVAL_CASE_ID: manifest.id,
          EVAL_CASE_MODE: manifest.mode,
        },
        ...(budget !== undefined ? { timeoutMs: budget } : {}),
      });
      graderStatus = graderRun.status;
      if (!graderRun.ok) {
        graderReasons.push(`grader command exited with status ${graderRun.status}`);
        const firstLine = graderRun.stderr.trim().split("\n")[0]?.trim();
        if (firstLine !== undefined && firstLine.length > 0) graderReasons.push(firstLine);
      }
    }
  }

  const rawResult: GraderResultRead = readGraderResult(resultPath);
  const inconsistency =
    rawResult.kind === "ok"
      ? validateGraderResult(rawResult.result, {
          caseId: manifest.id,
          mode: manifest.mode,
          invariants: manifest.invariants.map((invariant) => invariant.id),
        })
      : undefined;
  const result: GraderResultRead =
    inconsistency === undefined ? rawResult : { kind: "malformed", reason: inconsistency };
  const classification = classifyGrading({
    workspaceInstallOk: workspaceInstall.ok,
    graderInstallOk: graderInstall.ok,
    graderRan,
    graderStatus,
    result,
  });
  const graderResult = result.kind === "ok" ? result.result : undefined;

  const report: GradeReport = {
    schema_version: 1,
    case_id: graderResult?.case_id ?? manifest.id,
    mode: graderResult?.mode ?? manifest.mode,
    outcome: classification.outcome,
    invariants: graderResult?.invariants ?? [],
    reasons: [...classification.reasons, ...graderReasons, ...(graderResult?.reasons ?? [])],
    harness: {
      submitted: path.resolve(submittedDir),
      scratch,
      scratch_removed: false,
      workspace_install_ok: workspaceInstall.ok,
      grader_install_ok: graderInstall.ok,
      grader_status: graderStatus,
      duration_ms: Date.now() - startedAt,
      expected_invariants: manifest.invariants.map((invariant) => invariant.id),
    },
    report_path: "",
  };

  const target = options.out ?? outDir(root);
  mkdirSync(target, { recursive: true });
  const reportPath = path.join(target, `grade-${slug}-${suffix}.json`);
  report.report_path = reportPath;
  writeReport(reportPath, report);

  if (isRecordedJudgment(classification.outcome)) {
    try {
      rmSync(scratch, { recursive: true, force: true });
      report.harness.scratch_removed = true;
    } catch (error) {
      report.harness.scratch_cleanup_error = error instanceof Error ? error.message : String(error);
    }
    try {
      writeReport(reportPath, report);
    } catch (error) {
      // The durable report still carries the judgment, with a stale flag. A
      // direct write hits a different failure surface than temp + rename and
      // persists both the flag and a note when it lands.
      report.reasons.push(
        `atomic report flag update failed, retried with a direct write: ${error instanceof Error ? error.message : String(error)}`,
      );
      try {
        writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      } catch (directError) {
        // The report path is unwritable; only the returned report can carry
        // the truth. The flag on disk errs toward "retained".
        report.reasons.push(
          `scratch_removed flag update failed: ${directError instanceof Error ? directError.message : String(directError)}`,
        );
      }
    }
  }

  return report;
}
