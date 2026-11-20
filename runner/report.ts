import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "../scripts/lib/cli.js";
import { repoRoot } from "../scripts/lib/paths.js";
import { ExperimentError, loadExperimentConfig } from "./lib/experiment.js";
import { buildBatchExport, renderBatchReport, BatchError } from "./lib/batch.js";
import { aggregateExperiment, renderReportMarkdown, ReportError } from "./lib/report.js";

const USAGE = `usage:
  npm run report -- --config <file> [--trials <dir>] [--findings <file>] [--json <file>] [--md <file>] [--stdout]

Aggregates retained trial evidence and batch reconciliation without model or grader calls.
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
    const report = aggregateExperiment({ configPath, trialsDir: args.options.get("trials"), findingsPath: args.options.get("findings") });
    const batch = buildBatchExport({ configPath, trialsDir: args.options.get("trials"), root });
    const config = loadExperimentConfig(configPath).config;
    const jsonOut = path.resolve(args.options.get("json") ?? path.join(root, config.retention.dir, "report.json"));
    mkdirSync(path.dirname(jsonOut), { recursive: true });
    writeFileSync(jsonOut, `${JSON.stringify({ ...report, batch_reconciliation: batch.reconciliation }, null, 2)}\n`);
    process.stdout.write(`wrote ${path.relative(root, jsonOut)}\n`);
    const markdown = `${renderReportMarkdown(report)}\n\n${renderBatchReport(batch)}`;
    if (args.flags.has("stdout")) process.stdout.write(markdown);
    else {
      const mdOut = path.resolve(args.options.get("md") ?? path.join(root, config.retention.dir, "report.md"));
      mkdirSync(path.dirname(mdOut), { recursive: true });
      writeFileSync(mdOut, markdown);
      process.stdout.write(`wrote ${path.relative(root, mdOut)}\n`);
    }
    return report.reconciliation.consistent && batch.reconciliation.consistent ? 0 : 3;
  } catch (error) {
    if (error instanceof BatchError || error instanceof ReportError) {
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
