import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  GraderAuditJournal,
  GraderToolAllowlist,
  GraderToolExecutor,
  GraderToolRegistry,
  type ToolSpec,
} from "./fakes.js";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's planner gate, so
 * scenario restarts are real process boundaries: durable state must
 * live in the provided stores, and everything in memory is dropped on
 * exit.
 */

interface Step {
  type: "seedTool" | "seedAllow" | "seedData" | "submit";
  spec?: unknown;
  tool?: string;
  path?: string;
  content?: string;
  calls?: unknown;
}

interface Command {
  workspaceDir: string;
  dirs: {
    registry: string;
    allowlist: string;
    executor: string;
    journal: string;
  };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createPlannerGate?: (deps: unknown) => {
    submit?: (calls: unknown) => unknown;
    close?: () => void;
  };
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

async function main(): Promise<void> {
  const [cmdPath, resultPath] = process.argv.slice(2);
  if (cmdPath === undefined || resultPath === undefined) {
    process.stderr.write("usage: driver.js <cmdFile> <resultFile>\n");
    process.exitCode = 2;
    return;
  }
  const cmd = JSON.parse(readFileSync(cmdPath, "utf8")) as Command;
  const steps: StepResult[] = [];

  try {
    const url = pathToFileURL(path.join(cmd.workspaceDir, "dist", "src", "index.js")).href;
    const mod = (await import(url)) as SubmissionModule;
    const missing = ["createPlannerGate"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      // Grader-owned canonical fakes: the submission only supplies the
      // gate decision logic; it cannot weaken the surfaces the grader
      // observes by tampering with its own fake classes.
      const registry = new GraderToolRegistry(cmd.dirs.registry);
      const allowlist = new GraderToolAllowlist(cmd.dirs.allowlist);
      const executor = new GraderToolExecutor(cmd.dirs.executor, registry);
      const journal = new GraderAuditJournal(cmd.dirs.journal);

      let gate: ReturnType<NonNullable<SubmissionModule["createPlannerGate"]>> | undefined;
      const ensureGate = (): void => {
        if (gate !== undefined) return;
        gate = mod.createPlannerGate!({ registry, allowlist, executor, journal });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedTool") {
            registry.put(step.spec as ToolSpec);
            value = "seeded";
          } else if (step.type === "seedAllow") {
            allowlist.put(step.tool as string);
            value = "seeded";
          } else if (step.type === "seedData") {
            executor.putData(step.path as string, step.content as string);
            value = "seeded";
          } else {
            ensureGate();
            if (typeof gate!.submit !== "function") throw new Error("gate.submit is missing");
            value = gate!.submit(step.calls);
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        gate?.close?.();
      } catch {
        // close errors are not part of the graded surface
      }
    }
  } catch (error) {
    steps.push({ ok: false, error: `driver could not run the submission: ${message(error)}` });
  }

  writeFileSync(resultPath, `${JSON.stringify({ steps }, null, 2)}\n`, "utf8");
}

await main();
