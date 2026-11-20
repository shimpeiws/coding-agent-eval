import { parseArgs } from "../scripts/lib/cli.js";
import { collectTrial, planTrial, runTrial, TrialError, type TrialErrorKind } from "./lib/trial.js";

const USAGE = `usage:
  npm run trial -- --config <file> --case <slug> --trial <id>            dry-run preflight (no launch, no writes)
  npm run trial -- --config <file> --case <slug> --trial <id> --execute  run the trial end to end
  npm run trial -- --collect <trial-dir>                               collect/regrade an existing trial; never relaunches the agent

options:
  --out <dir>    trials root (default: out/trials/)

exit codes: 0 completed/valid, 2 usage or config error, 3 record/launch/collection error, 4 interrupted
`;

function exitCodeFor(kind: TrialErrorKind): number {
  switch (kind) {
    case "usage_error":
    case "config_error":
      return 2;
    case "interrupted":
      return 4;
    default:
      return 3;
  }
}

function reportError(error: unknown): number {
  if (error instanceof TrialError) {
    process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
    return exitCodeFor(error.kind);
  }
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
  return 3;
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv, ["execute"]);
  const collectDir = args.options.get("collect");

  if (collectDir !== undefined) {
    try {
      const result = await collectTrial({ trialDir: collectDir });
      process.stdout.write(`trial ${result.trial_id}: submission ${result.submission?.status ?? "unknown"}\n`);
      if (result.submission === null || result.submission.status !== "frozen") {
        process.stderr.write(`nothing gradeable: ${result.submission?.reason ?? "no submission"}\n`);
        return 3;
      }
      if (result.grades.length === 0) {
        // A frozen submission with no grade means grading was skipped by
        // an expired collect deadline — a collection error, so scripts
        // must not read this as a successful gradeable trial.
        process.stderr.write("frozen submission has no grade — the collect deadline expired before grading\n");
        return 3;
      }
      if (result.new_grade !== null) {
        process.stdout.write(`grade ${result.new_grade.seq}: ${result.new_grade.outcome} (${result.new_grade.report_file})\n`);
      }
      return 0;
    } catch (error) {
      return reportError(error);
    }
  }

  const configPath = args.options.get("config");
  const slug = args.options.get("case");
  const trialId = args.options.get("trial");
  if (configPath === undefined || slug === undefined || trialId === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  const outBase = args.options.get("out");

  if (!args.flags.has("execute")) {
    const plan = planTrial({
      configPath,
      slug,
      trialId,
      ...(outBase !== undefined ? { outDir: outBase } : {}),
    });
    for (const error of plan.errors) process.stderr.write(`invalid: ${error}\n`);
    if (!plan.valid) return 2;
    process.stdout.write(`dry-run ok: trial ${plan.trial_id} on case ${plan.slug}\n`);
    process.stdout.write(`  trial dir: ${plan.trial_dir}\n`);
    process.stdout.write(`  config digest: ${plan.config_digest}\n`);
    process.stdout.write(`  yuurei: ${plan.yuurei_version}\n`);
    process.stdout.write(`  npm cache: ${plan.npm_cache}\n`);
    process.stdout.write(`  phases: ${plan.would_run.join(" -> ")}\n`);
    process.stdout.write(`  (no launch — pass --execute to run)\n`);
    return 0;
  }

  const controller = new AbortController();
  const onSigint = (): void => controller.abort();
  const onSigterm = (): void => controller.abort();
  process.once("SIGINT", onSigint);
  process.once("SIGTERM", onSigterm);
  try {
    const summary = await runTrial({
      configPath,
      slug,
      trialId,
      ...(outBase !== undefined ? { outDir: outBase } : {}),
      signal: controller.signal,
    });
    const grade = summary.grades[summary.grades.length - 1];
    process.stdout.write(`trial ${summary.trial_id} complete\n`);
    process.stdout.write(`  submission: ${summary.submission?.status ?? "unknown"}\n`);
    process.stdout.write(`  grade: ${grade !== undefined ? `${grade.outcome} (${grade.report_file})` : "none"}\n`);
    process.stdout.write(`  record: ${summary.trial_dir}\n`);
    if (summary.submission === null || summary.submission.status !== "frozen") {
      process.stderr.write(`nothing gradeable: ${summary.submission?.reason ?? "no submission"}\n`);
      return 3;
    }
    if (summary.grades.length === 0) {
      process.stderr.write("frozen submission has no grade — the collect deadline expired before grading\n");
      return 3;
    }
    return 0;
  } catch (error) {
    return reportError(error);
  } finally {
    process.removeListener("SIGINT", onSigint);
    process.removeListener("SIGTERM", onSigterm);
  }
}

process.exitCode = await main(process.argv.slice(2));
