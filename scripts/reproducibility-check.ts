import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { gradeWorkspace } from "./lib/grade.js";
import { outDir, repoRoot, timestamp } from "./lib/paths.js";
import { compareGradeReports, reproducibilityExitCode } from "./lib/reproducibility.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slug = args.positionals[0];
  const submitted = args.options.get("dir");
  if (slug === undefined || submitted === undefined) {
    process.stderr.write("usage: reproducibility-check <slug> --dir DIR [--out DIR]\n");
    return 2;
  }

  const root = repoRoot();
  const dir = path.resolve(submitted);
  const out = args.options.get("out");
  const first = gradeWorkspace(slug, dir, { root, out, label: "repro-1" });
  const second = gradeWorkspace(slug, dir, { root, out, label: "repro-2" });
  const comparison = compareGradeReports(first, second);

  const target = out ?? outDir(root);
  mkdirSync(target, { recursive: true });
  const reportPath = path.join(target, `repro-${slug}-${timestamp()}.json`);
  writeFileSync(
    reportPath,
    `${JSON.stringify({ ...comparison, report_path: reportPath, runs: [first.report_path, second.report_path] }, null, 2)}\n`,
    "utf8",
  );

  process.stdout.write(`case: ${slug}\n`);
  process.stdout.write(`first outcome: ${comparison.first_outcome}\n`);
  process.stdout.write(`second outcome: ${comparison.second_outcome}\n`);
  process.stdout.write(`reproducibility: ${comparison.status}\n`);
  for (const reason of comparison.reasons) {
    process.stdout.write(`  reason: ${reason}\n`);
  }
  process.stdout.write(`report: ${reportPath}\n`);

  return reproducibilityExitCode(comparison.status);
}

process.exitCode = main(process.argv.slice(2));
