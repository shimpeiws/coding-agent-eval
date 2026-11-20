import { existsSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { repoRoot } from "./lib/paths.js";
import { validateSubmissionPackage } from "./lib/submission-pack.js";
import { scanSubmission } from "./lib/submission-scan.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv, []);
  const target = args.options.get("dir") ?? path.join(repoRoot(), "submission");
  if (!existsSync(target)) {
    process.stderr.write(`check-submission: target not found: ${target}\n`);
    return 2;
  }
  const result = scanSubmission(target);
  const { problems } = validateSubmissionPackage(target);

  const findings = result.findings.map((f) => `${f.path}: ${f.reason}`);
  for (const problem of problems) findings.push(problem);

  if (findings.length === 0) {
    process.stdout.write(
      `submission: sharing ok (${target}; ${result.taskCount} task(s), ${result.totalBytes} bytes)\n`,
    );
    return 0;
  }
  for (const finding of findings) {
    process.stderr.write(`${finding}\n`);
  }
  process.stderr.write(`submission: sharing check failed (${findings.length} finding(s))\n`);
  return 1;
}

process.exitCode = main(process.argv.slice(2));
