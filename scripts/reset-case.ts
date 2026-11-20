import { parseArgs } from "./lib/cli.js";
import { resetCase } from "./lib/reset.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slug = args.positionals[0];
  if (slug === undefined || slug.trim().length === 0) {
    process.stderr.write("usage: reset-case <slug>\n");
    return 2;
  }

  const result = resetCase(slug);
  const summary = `${result.slug}: removed ${result.removedScratch} scratch dir(s), ${result.removedOut} report(s)`;

  if (!result.workspaceExists) {
    process.stderr.write(`${summary}\n`);
    process.stderr.write(`reset-case: case workspace not found at ${result.workspace}\n`);
    return 2;
  }

  if (result.gitRestoreSkippedReason !== undefined) {
    process.stdout.write(`${summary}; skipped git restore because the ${result.gitRestoreSkippedReason}\n`);
    return 0;
  }

  process.stdout.write(`${summary}\n`);
  return result.gitRestored ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
