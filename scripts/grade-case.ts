import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { gradeWorkspace } from "./lib/grade.js";
import { exitCodeFor } from "./lib/outcome.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slug = args.positionals[0];
  const submitted = args.options.get("dir");
  if (slug === undefined || submitted === undefined) {
    process.stderr.write("usage: grade-case <slug> --dir DIR [--out DIR]\n");
    return 2;
  }

  const report = gradeWorkspace(slug, path.resolve(submitted), { out: args.options.get("out") });

  process.stdout.write(`case: ${report.case_id} (mode ${report.mode})\n`);
  process.stdout.write(`outcome: ${report.outcome}\n`);
  for (const invariant of report.invariants) {
    const status = invariant.passed ? "pass" : "fail";
    process.stdout.write(`  [${status}] ${invariant.id} ${invariant.description}\n`);
  }
  for (const reason of report.reasons) {
    process.stdout.write(`  reason: ${reason}\n`);
  }
  process.stdout.write(`report: ${report.report_path}\n`);

  return exitCodeFor(report.outcome);
}

process.exitCode = main(process.argv.slice(2));
