import { existsSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { loadCase } from "./lib/case-manifest.js";
import { caseDir, repoRoot } from "./lib/paths.js";
import { scanWorkspace } from "./lib/isolation.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv, ["include-dependencies"]);
  const slug = args.positionals[0];
  if (slug === undefined) {
    process.stderr.write("usage: check-isolation <slug> [--dir DIR] [--include-dependencies]\n");
    return 2;
  }

  const root = repoRoot();
  const manifest = loadCase(slug, root);
  const explicitDir = args.options.get("dir");
  const target = explicitDir ?? path.join(caseDir(slug, root), manifest.workspaceDir);
  if (!existsSync(target)) {
    process.stderr.write(`check-isolation: target not found: ${target}\n`);
    return 2;
  }
  const includeDependencyDirs = explicitDir === undefined || args.flags.has("include-dependencies");
  const findings = scanWorkspace(target, { includeDependencyDirs });

  if (findings.length === 0) {
    process.stdout.write(`${slug}: isolation ok (${target})\n`);
    return 0;
  }

  for (const finding of findings) {
    process.stderr.write(`${finding.path}: ${finding.reason}\n`);
  }
  process.stderr.write(`${slug}: isolation failed (${findings.length} finding(s))\n`);
  return 1;
}

process.exitCode = main(process.argv.slice(2));
