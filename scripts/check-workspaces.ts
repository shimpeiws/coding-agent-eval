import { listCases } from "./lib/case-manifest.js";
import { parseArgs } from "./lib/cli.js";
import { runWorkspaceCheck, workspaceFailureReasons, workspaceOk } from "./lib/workspaces.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slugs = args.positionals.length > 0 ? args.positionals : listCases();

  let failures = 0;
  for (const slug of slugs) {
    const check = runWorkspaceCheck(slug);
    if (workspaceOk(check)) {
      process.stdout.write(`${slug}: workspace ok (install, build, public tests)\n`);
      continue;
    }
    failures += 1;
    process.stderr.write(`${slug}: workspace FAILED\n`);
    for (const reason of workspaceFailureReasons(check)) {
      process.stderr.write(`  ${reason}\n`);
    }
  }

  process.stdout.write(`workspaces: ${failures} failure(s), ${slugs.length - failures} ok\n`);
  return failures === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
