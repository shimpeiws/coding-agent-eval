import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { GraderAuditJournal, GraderCardLedger, GraderRunRegistry } from "./fakes.js";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's reattacher, so
 * scenario restarts are real process boundaries: durable state must live
 * in the provided stores, and everything in memory is dropped on exit.
 */

interface Step {
  type: "seedCard" | "seedRun" | "reattach";
  card?: unknown;
  run?: unknown;
  cardId?: string;
}

interface Command {
  workspaceDir: string;
  dirs: { cards: string; runs: string; journal: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createReattacher?: (deps: unknown) => {
    reattach?: (cardId: string) => unknown;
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
    const missing = ["createReattacher"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      // Grader-owned canonical fakes: the submission only supplies the
      // reattach decision logic; it cannot weaken the surfaces the
      // grader observes by tampering with its own fake classes.
      const cards = new GraderCardLedger(cmd.dirs.cards);
      const runs = new GraderRunRegistry(cmd.dirs.runs);
      const journal = new GraderAuditJournal(cmd.dirs.journal);

      let reattacher: ReturnType<NonNullable<SubmissionModule["createReattacher"]>> | undefined;
      const ensureReattacher = (): void => {
        if (reattacher !== undefined) return;
        reattacher = mod.createReattacher!({
          cards,
          runs,
          journal,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedCard") {
            cards.put(step.card as Parameters<GraderCardLedger["put"]>[0]);
            value = "seeded";
          } else if (step.type === "seedRun") {
            runs.put(step.run as Parameters<GraderRunRegistry["put"]>[0]);
            value = "seeded";
          } else {
            ensureReattacher();
            if (typeof reattacher!.reattach !== "function") throw new Error("reattacher.reattach is missing");
            value = reattacher!.reattach(step.cardId as string);
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        reattacher?.close?.();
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
