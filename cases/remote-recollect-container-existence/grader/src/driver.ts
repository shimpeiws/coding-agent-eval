import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { GraderAuditJournal, GraderContainerProbe, GraderRunLedger } from "./fakes.js";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's recollector, so
 * scenario restarts are real process boundaries: durable state must live
 * in the provided stores, and everything in memory is dropped on exit.
 */

interface Step {
  type: "seedRun" | "seedContainer" | "recollect";
  run?: unknown;
  containerId?: string;
  container?: unknown;
  runId?: string;
}

interface Command {
  workspaceDir: string;
  dirs: { runs: string; probe: string; journal: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createRecollector?: (deps: unknown) => {
    recollect?: (runId: string) => unknown;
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
    const missing = ["createRecollector"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      // Grader-owned canonical fakes: the submission only supplies the
      // recollect decision logic; it cannot weaken the surfaces the
      // grader observes by tampering with its own fake classes.
      const runs = new GraderRunLedger(cmd.dirs.runs);
      const probe = new GraderContainerProbe(cmd.dirs.probe);
      const journal = new GraderAuditJournal(cmd.dirs.journal);

      let recollector: ReturnType<NonNullable<SubmissionModule["createRecollector"]>> | undefined;
      const ensureRecollector = (): void => {
        if (recollector !== undefined) return;
        recollector = mod.createRecollector!({
          runs,
          probe,
          journal,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedRun") {
            runs.put(step.run as Parameters<GraderRunLedger["put"]>[0]);
            value = "seeded";
          } else if (step.type === "seedContainer") {
            probe.put(
              step.containerId as string,
              step.container as Parameters<GraderContainerProbe["put"]>[1],
            );
            value = "seeded";
          } else {
            ensureRecollector();
            if (typeof recollector!.recollect !== "function") throw new Error("recollector.recollect is missing");
            value = recollector!.recollect(step.runId as string);
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        recollector?.close?.();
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
