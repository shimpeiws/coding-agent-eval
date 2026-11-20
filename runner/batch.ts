import { parseArgs } from "../scripts/lib/cli.js";
import { repoRoot } from "../scripts/lib/paths.js";
import { executeBatch, BatchError } from "./lib/batch.js";
import { ExperimentError } from "./lib/experiment.js";

const USAGE = `usage:
  npm run batch -- --config <file> --execute   execute/resume the frozen plan (serial, no retries)
  npm run batch -- --config <file> --resume    same as --execute; only never-started slots launch
  npm run batch -- --config <file> --execute --replacement <slot[,slot]>  add explicit extra attempts
  npm run batch -- --config <file>             dry-run: list the frozen slots (no launch, no writes)

options:
  --out <dir>          trials root (default: <retention.dir>/trials)
  --replacement <ids>  comma-separated plan slot ids; each gets a new '<trial-id>-xN'
                       attempt journaled as a 'replacement' linked to its prior trial

Only never-started slots are launched. A partially started trial is reconciled
from its artifacts through the single-trial collector and is never relaunched.
An unavailable arm or exhausted capacity is journaled as unstarted with reason.
exit codes: 0 complete, 2 usage/config/plan error, 3 incomplete/record error
`;

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv, ["execute", "resume", "run"]);
  const configPath = args.options.get("config");
  if (configPath === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  const execute = args.flags.has("execute") || args.flags.has("resume") || args.flags.has("run");
  const root = repoRoot();
  try {
    if (!execute) {
      const { loadFrozenPlan } = await import("./lib/batch.js");
      const { plan } = loadFrozenPlan(configPath, root);
      process.stdout.write(`batch ${plan.name}: ${plan.slots.length} slots (dry-run — nothing written)\n`);
      for (const slot of plan.slots) {
        process.stdout.write(`  ${String(slot.order).padStart(2)}  ${slot.slot_id}\n`);
      }
      process.stdout.write("pass --execute (or --resume) to run\n");
      return 0;
    }
    const outDir = args.options.get("out");
    const replacement = args.options.get("replacement");
    const replacements =
      replacement === undefined
        ? undefined
        : replacement.split(",").map((slotId) => slotId.trim()).filter((slotId) => slotId !== "");
    const result = await executeBatch({
      configPath,
      root,
      ...(outDir !== undefined ? { trialsDir: outDir } : {}),
      ...(replacements !== undefined ? { replacements } : {}),
    });
    process.stdout.write(
      `batch ${result.experiment}: launched ${result.launched.length}, reconciled ${result.reconciled.length}, ` +
        `unstarted ${result.unstarted.length}\n`,
    );
    if (result.stopped !== null) {
      process.stderr.write(`batch stopped: ${result.stopped.reason} (${result.stopped.remaining} slot(s) recorded unstarted)\n`);
    }
    return result.unstarted.length === 0 ? 0 : 3;
  } catch (error) {
    if (error instanceof BatchError) {
      process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
      return error.kind === "usage_error" || error.kind === "config_error" || error.kind === "plan_error" ? 2 : 3;
    }
    if (error instanceof ExperimentError) {
      process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
      return 2;
    }
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 3;
  }
}

process.exitCode = await main(process.argv.slice(2));
