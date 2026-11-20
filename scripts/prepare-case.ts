import { parseArgs } from "./lib/cli.js";
import { prepareCase } from "./lib/case-actions.js";
import { publish } from "./lib/exec.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slug = args.positionals[0];
  if (slug === undefined) {
    process.stderr.write("usage: prepare-case <slug> [--out DIR]\n");
    return 2;
  }

  const prepared = prepareCase(slug, { out: args.options.get("out") });

  if (!prepared.install.ok) {
    publish(prepared.install);
    process.stderr.write(`workspace install failed for ${slug}\n`);
    return 1;
  }

  if (prepared.findings.length > 0) {
    for (const finding of prepared.findings) {
      process.stderr.write(`isolation: ${finding.path}: ${finding.reason}\n`);
    }
    process.stderr.write(`isolation check failed for ${slug}\n`);
    return 1;
  }

  process.stdout.write(`${prepared.repoDir}\n`);
  process.stdout.write(`${prepared.taskPath}\n`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
