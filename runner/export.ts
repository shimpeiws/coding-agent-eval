import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "../scripts/lib/cli.js";
import { repoRoot } from "../scripts/lib/paths.js";
import { buildBatchExport, BatchError } from "./lib/batch.js";
import { ExperimentError, loadExperimentConfig } from "./lib/experiment.js";

const USAGE = `usage:
  npm run export -- --config <file> [--trials <dir>] [--out <file>] [--stdout]

Writes the machine-readable experiment export (default:
<retention.dir>/export.json). It includes every planned slot, every bound and
diagnostic attempt, requested/observed configuration ids, phase statuses,
submission digest/completeness, per-invariant outcomes, elapsed time,
usage/cost coverage and evidence pointers. No model or grader is called.
exit codes: 0 ok, 2 config/plan error, 3 record error
`;

function main(argv: readonly string[]): number {
  const args = parseArgs(argv, ["stdout"]);
  const configPath = args.options.get("config");
  if (configPath === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  const root = repoRoot();
  try {
    const report = buildBatchExport({
      configPath,
      ...(args.options.get("trials") !== undefined ? { trialsDir: args.options.get("trials") } : {}),
      root,
    });
    const json = `${JSON.stringify(report, null, 2)}\n`;
    if (args.flags.has("stdout")) {
      process.stdout.write(json);
      return 0;
    }
    const config = loadExperimentConfig(configPath).config;
    const out = path.resolve(
      args.options.get("out") ?? path.join(root, config.retention.dir, "export.json"),
    );
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, json);
    process.stdout.write(`wrote ${path.relative(root, out)}\n`);
    return report.reconciliation.consistent ? 0 : 3;
  } catch (error) {
    if (error instanceof BatchError) {
      process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
      return error.kind === "record_error" ? 3 : 2;
    }
    if (error instanceof ExperimentError) {
      process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
      return 2;
    }
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 3;
  }
}

process.exitCode = main(process.argv.slice(2));
