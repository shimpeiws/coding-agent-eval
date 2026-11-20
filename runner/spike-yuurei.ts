import path from "node:path";
import { parseArgs } from "../scripts/lib/cli.js";
import { outDir, repoRoot, timestamp } from "../scripts/lib/paths.js";
import { runSpike } from "./lib/spike.js";

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const slug = args.positionals[0] ?? "completed-run-adoption";
  const out = args.options.get("out") ?? path.join(outDir(repoRoot()), `spike-yuurei-${slug}-${timestamp()}`);
  const only = args.options.get("only");

  const summary = runSpike({
    slug,
    outDir: out,
    ...(only !== undefined ? { only } : {}),
  });

  process.stdout.write(`case: ${summary.slug}\n`);
  process.stdout.write(`yuurei: ${summary.yuurei_version} (node ${summary.node_version})\n`);
  for (const obs of summary.observations) {
    const failed = obs.assertions.filter((a) => !a.ok);
    const status = failed.length === 0 ? "ok" : `FAILED (${failed.map((f) => f.id).join(", ")})`;
    process.stdout.write(`${obs.scenario}: ${status} (run ${obs.run_id ?? "-"}, cli exit ${obs.cli_exit})\n`);
    for (const f of failed) {
      process.stdout.write(`  [fail] ${f.id}: ${f.detail}\n`);
    }
  }
  // The save-failure probe folds into summary.ok but is not an observation —
  // print it or a probe failure exits 1 with every scenario reading ok.
  const probe = summary.save_failure_probe;
  const probeStatus =
    probe["skipped"] !== undefined
      ? `skipped (${String(probe["skipped"])})`
      : probe["ok"] === true
        ? "ok"
      : `FAILED (cli exit ${String(probe["cli_exit"])}, run_dir_created ${String(probe["run_dir_created"])}, eacces ${String(probe["eacces_diagnostic"])}, runs-dir ${String(probe["runs_dir_diagnostic"])})`;
  process.stdout.write(`save-failure-probe: ${probeStatus}\n`);
  process.stdout.write(`evidence: ${summary.out_dir}\n`);
  return summary.ok ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
