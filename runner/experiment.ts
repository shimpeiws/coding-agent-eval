import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "../scripts/lib/cli.js";
import { repoRoot } from "../scripts/lib/paths.js";
import {
  experimentPreflight,
  ExperimentError,
  generatePlan,
  loadExperimentConfig,
  type ExperimentPlan,
} from "./lib/experiment.js";
import { appendJournal, readJournal } from "./lib/journal.js";

const USAGE = `usage:
  npm run experiment -- --config <file>              dry-run: validate and list every planned slot (no writes, no model calls)
  npm run experiment -- --config <file> --plan       regenerate experiments/<name>.plan.json and journal it
  npm run experiment -- --config <file> --check      verify the committed plan matches a regeneration
  npm run experiment -- --config <file> --preflight  validate availability/auth/capacity (yuurei doctor; no paid generation)
  npm run experiment -- --config <file> --run        execute/resume the frozen plan (same as npm run batch --execute)
  npm run experiment -- --config <file> --run --replacement <slot[,slot]>  add explicit extra attempts
  npm run experiment -- --config <file> --export     write the machine-readable export (no model calls)
  npm run experiment -- --config <file> --report     write the sanitized markdown report + JSON

exit codes: 0 ok, 2 usage/config error, 3 plan mismatch, preflight blocked or batch incomplete
`;

function planPathFor(root: string, name: string): string {
  return path.join(root, "experiments", `${name}.plan.json`);
}

function reportError(error: unknown): number {
  if (error instanceof ExperimentError) {
    process.stderr.write(`error [${error.kind}]: ${error.message}\n`);
    return error.kind === "config_error" || error.kind === "usage_error" ? 2 : 3;
  }
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
  return 3;
}

function printSlots(plan: ExperimentPlan): void {
  for (const slot of plan.slots) {
    process.stdout.write(
      `  ${String(slot.order).padStart(2)}  ${slot.slot_id}  (${slot.case} × ${slot.configuration}, rep ${slot.repetition})\n`,
    );
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv, ["plan", "check", "preflight", "run", "resume", "execute", "export", "report"]);
  const configPath = args.options.get("config");
  if (configPath === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  const root = repoRoot();

  // Execution and export share the batch module's frozen-plan checks. They
  // are imported lazily so the plan/preflight path stays dependency-light
  // and this CLI does not create an import cycle.
  if (args.flags.has("run") || args.flags.has("resume") || args.flags.has("execute")) {
    try {
      const { executeBatch } = await import("./lib/batch.js");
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
        process.stderr.write(`batch stopped: ${result.stopped.reason}\n`);
      }
      return result.unstarted.length === 0 ? 0 : 3;
    } catch (error) {
      return reportError(error);
    }
  }

  if (args.flags.has("export")) {
    try {
      const { buildBatchExport } = await import("./lib/batch.js");
      const { config } = loadExperimentConfig(configPath);
      const trialsDir = args.options.get("out");
      const report = buildBatchExport({
        configPath,
        root,
        ...(trialsDir !== undefined ? { trialsDir } : {}),
      });
      const out = path.join(root, config.retention.dir, "export.json");
      writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      process.stdout.write(`wrote ${path.relative(root, out)}\n`);
      return report.reconciliation.consistent ? 0 : 3;
    } catch (error) {
      return reportError(error);
    }
  }

  if (args.flags.has("report")) {
    try {
      const { buildBatchExport, renderBatchReport } = await import("./lib/batch.js");
      const { config } = loadExperimentConfig(configPath);
      const trialsDir = args.options.get("out");
      const report = buildBatchExport({
        configPath,
        root,
        ...(trialsDir !== undefined ? { trialsDir } : {}),
      });
      const jsonOut = path.join(root, config.retention.dir, "report.json");
      const mdOut = path.join(root, config.retention.dir, "report.md");
      writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      writeFileSync(mdOut, renderBatchReport(report), "utf8");
      process.stdout.write(`wrote ${path.relative(root, jsonOut)} and ${path.relative(root, mdOut)}\n`);
      return report.reconciliation.consistent ? 0 : 3;
    } catch (error) {
      return reportError(error);
    }
  }

  // --preflight is dispatched before the strict load: a broken config or a
  // missing case is exactly what preflight exists to diagnose, so it must
  // reach its own fail-closed report instead of dying in generatePlan.
  if (args.flags.has("preflight")) {
    try {
      const report = experimentPreflight({ configPath });
      process.stdout.write(`preflight ${report.name ?? path.basename(configPath)}: ${report.valid ? "valid" : "BLOCKED"}\n`);
      for (const error of report.config_errors) process.stderr.write(`  config: ${error}\n`);
      process.stdout.write(`  yuurei: ${report.yuurei_version ?? "none"} ${report.yuurei_pin_ok ? "(pinned)" : "(PIN MISMATCH)"}\n`);
      for (const c of report.cases) {
        process.stdout.write(`  case ${c.slug}: ${c.ok ? "ok" : `FAIL — ${c.problems.join("; ")}`}\n`);
      }
      process.stdout.write(`  npm cache (${report.npm_cache || "unset"}): ${report.npm_cache_ok ? "resolvable" : "NOT resolvable"}\n`);
      process.stdout.write(
        `  retention ${report.retention_dir || "(unset)"}: ${report.retention_writable ? "writable" : "NOT writable"}` +
          (report.free_bytes !== null
            ? `, ${report.free_bytes} free bytes${report.required_free_bytes !== null ? ` (required ${report.required_free_bytes})` : ""}`
            : "") +
          `${report.capacity_ok === false ? " — BELOW CAPACITY" : ""}\n`,
      );
      for (const arm of report.arms) {
        process.stdout.write(
          `  arm ${arm.id} (${arm.runtime} / ${arm.model}): ${arm.ready ? "ready" : `not ready — ${arm.detail}`}\n`,
        );
      }
      process.stdout.write("  (no model calls were made; auth state only)\n");
      return report.valid ? 0 : 3;
    } catch (error) {
      return reportError(error);
    }
  }

  try {
    const { config, digest } = loadExperimentConfig(configPath);
    const plan = generatePlan(config, digest, root);

    const planPath = planPathFor(root, config.name);
    if (args.flags.has("plan")) {
      writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
      const journalFile = path.join(root, config.retention.dir, "journal.jsonl");
      appendJournal(journalFile, { kind: "planned", plan_digest: plan.plan_digest, slots: plan.slots.length });
      process.stdout.write(`wrote ${path.relative(root, planPath)} (${plan.slots.length} slots, ${plan.plan_digest.slice(0, 19)}…)\n`);
      process.stdout.write(`journaled to ${path.relative(root, journalFile)}\n`);
      return 0;
    }

    if (args.flags.has("check")) {
      if (!existsSync(planPath)) {
        process.stderr.write(`missing committed plan: ${path.relative(root, planPath)} — run with --plan\n`);
        return 3;
      }
      const committed = JSON.parse(readFileSync(planPath, "utf8")) as ExperimentPlan;
      const expected = `${JSON.stringify(committed)}\n`;
      const actual = `${JSON.stringify(plan)}\n`;
      if (expected !== actual) {
        process.stderr.write(`plan mismatch: ${path.relative(root, planPath)} is stale — regenerate with --plan\n`);
        return 3;
      }
      const journal = readJournal(path.join(root, config.retention.dir, "journal.jsonl"));
      if (!journal.ok) {
        for (const error of journal.errors) process.stderr.write(`  journal: ${error}\n`);
        return 3;
      }
      process.stdout.write(`plan ok: ${plan.slots.length} slots, digest ${plan.plan_digest}\n`);
      return 0;
    }

    // Default: dry-run. Validate, then list the exact slots — nothing else.
    process.stdout.write(`experiment ${config.name}: ${plan.slots.length} slots (fixed order, serial, no retry)\n`);
    printSlots(plan);
    process.stdout.write(`plan digest: ${plan.plan_digest}\n`);
    process.stdout.write("(dry-run — nothing was written and no runtime was contacted)\n");
    return 0;
  } catch (error) {
    return reportError(error);
  }
}

process.exitCode = await main(process.argv.slice(2));
