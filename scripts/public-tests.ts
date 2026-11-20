import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { prepareCase } from "./lib/case-actions.js";
import { loadCase } from "./lib/case-manifest.js";
import { publish, run } from "./lib/exec.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slug = args.positionals[0];
  if (slug === undefined) {
    process.stderr.write("usage: public-tests <slug> [--dir DIR]\n");
    return 2;
  }

  const manifest = loadCase(slug);
  let repoDir = args.options.get("dir");

  if (repoDir === undefined) {
    const prepared = prepareCase(slug);
    if (!prepared.install.ok) {
      publish(prepared.install);
      process.stderr.write(`workspace install failed for ${slug}\n`);
      return 1;
    }
    if (prepared.findings.length > 0) {
      for (const finding of prepared.findings) {
        process.stderr.write(`isolation: ${finding.path}: ${finding.reason}\n`);
      }
      return 1;
    }
    repoDir = prepared.repoDir;
  }

  const [command, ...commandArgs] = manifest.publicTestCmd;
  if (command === undefined) {
    process.stderr.write(`case ${slug} declares no public test command\n`);
    return 2;
  }

  const result = run(command, commandArgs, { cwd: path.resolve(repoDir) });
  publish(result);
  return result.ok ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
