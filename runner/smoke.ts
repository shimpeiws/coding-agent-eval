import { parseArgs } from "../scripts/lib/cli.js";
import { ExperimentError } from "./lib/experiment.js";
import {
  buildSmokeReport,
  planSmokeLaunch,
  SMOKE_MAX_ATTEMPTS,
  SmokeRecordError,
} from "./lib/smoke.js";

const USAGE = `usage:
  npm run smoke -- --config <experiment.json> --arm <id> --case <slug>   resolve the next smoke attempt and write its derived trial config
  npm run smoke -- --report <trial-dir> --config <experiment.json>       print the sanitized smoke record JSON

exit codes: 0 ok, 2 usage/config error, 3 record error
`;

function reportError(error: unknown): number {
  if (error instanceof ExperimentError) {
    process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
    return error.kind === "config_error" || error.kind === "usage_error" ? 2 : 3;
  }
  if (error instanceof SmokeRecordError) {
    process.stderr.write(`error [record_error]: ${error.message}\n`);
    return 3;
  }
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
  return 3;
}

function main(argv: readonly string[]): number {
  const args = parseArgs(argv, []);
  const reportDir = args.options.get("report");
  const configPath = args.options.get("config");
  if (configPath === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }

  try {
    if (reportDir !== undefined) {
      const report = buildSmokeReport({ trialDir: reportDir, configPath });
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return 0;
    }

    const armId = args.options.get("arm");
    const caseSlug = args.options.get("case");
    if (armId === undefined || caseSlug === undefined) {
      process.stderr.write(USAGE);
      return 2;
    }
    const plan = planSmokeLaunch({ configPath, armId, caseSlug });
    process.stdout.write(`smoke attempt ${plan.attempt} of ${SMOKE_MAX_ATTEMPTS} (original + up to 2 diagnostic retries)\n`);
    for (const prior of plan.prior_attempts) {
      process.stdout.write(`  prior attempt: ${prior.trial_id}\n`);
    }
    process.stdout.write(`  trial id: ${plan.trial_id}\n`);
    process.stdout.write(`  arm: ${plan.arm}, case: ${plan.case}\n`);
    process.stdout.write(`  derived config: ${plan.config_path}\n`);
    process.stdout.write(
      `run: npm run trial -- --config ${plan.config_path} --case ${plan.case} --trial ${plan.trial_id} --out ${plan.out_dir} --execute\n`,
    );
    return 0;
  } catch (error) {
    return reportError(error);
  }
}

process.exitCode = main(process.argv.slice(2));
