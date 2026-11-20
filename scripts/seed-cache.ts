import { parseArgs } from "./lib/cli.js";
import { listCases } from "./lib/case-manifest.js";
import { seedCache } from "./lib/cache.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slugs = args.positionals.length > 0 ? args.positionals : listCases();

  process.stdout.write("seeding the local npm cache (network access permitted in this step only)\n");
  const result = seedCache(slugs);

  for (const entry of result.entries) {
    process.stdout.write(`${entry.slug}: ${entry.kind} -> ${entry.ok ? "seeded" : "FAILED"}\n`);
  }
  process.stdout.write(`cache: ${result.cache}\n`);
  return result.ok ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
