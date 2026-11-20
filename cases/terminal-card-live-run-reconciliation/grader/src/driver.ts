import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's sweeper, so scenario
 * restarts are real process boundaries: durable state must live in the
 * provided stores or under `workDir`, and everything in memory is dropped
 * on exit.
 */

interface Step {
  type: "seedCard" | "seedRun" | "seedEvent" | "setLimits" | "sweep" | "tryAdmit";
  card?: unknown;
  run?: unknown;
  event?: unknown;
  maxConcurrentLive?: number;
  now?: number;
}

interface Command {
  workspaceDir: string;
  dirs: { cards: string; runs: string; events: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface IndexModule {
  createSweeper?: (deps: unknown) => {
    sweep?: (now: number) => unknown;
    close?: () => void;
  };
}

interface CardsModule {
  CardLedger?: new (dir: string) => { put: (card: unknown) => void };
}

interface RunsModule {
  RunLedger?: new (dir: string) => {
    put: (run: unknown) => void;
    putLimits: (limits: unknown) => void;
    admit: (run: unknown) => unknown;
  };
}

interface EventsModule {
  ResumeEventLog?: new (dir: string) => { put: (event: unknown) => void };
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
    const base = path.join(cmd.workspaceDir, "dist", "src");
    // The stores are imported from their own modules: the submitted API
    // contract is `createSweeper` on `index.js`, while the ledgers are
    // provided components a submission may use without re-exporting them.
    const mod = (await import(pathToFileURL(path.join(base, "index.js")).href)) as IndexModule;
    const cardsMod = (await import(pathToFileURL(path.join(base, "cards.js")).href)) as CardsModule;
    const runsMod = (await import(pathToFileURL(path.join(base, "runs.js")).href)) as RunsModule;
    const eventsMod = (await import(pathToFileURL(path.join(base, "events.js")).href)) as EventsModule;
    const missing: string[] = [];
    if (typeof mod.createSweeper !== "function") missing.push("createSweeper");
    if (typeof cardsMod.CardLedger !== "function") missing.push("CardLedger");
    if (typeof runsMod.RunLedger !== "function") missing.push("RunLedger");
    if (typeof eventsMod.ResumeEventLog !== "function") missing.push("ResumeEventLog");
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      const cards = new cardsMod.CardLedger!(cmd.dirs.cards);
      const runs = new runsMod.RunLedger!(cmd.dirs.runs);
      const events = new eventsMod.ResumeEventLog!(cmd.dirs.events);

      let sweeper: ReturnType<NonNullable<IndexModule["createSweeper"]>> | undefined;
      const ensureSweeper = (): void => {
        if (sweeper !== undefined) return;
        sweeper = mod.createSweeper!({
          cards,
          runs,
          events,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedCard") {
            cards.put(step.card);
            value = "seeded";
          } else if (step.type === "seedRun") {
            runs.put(step.run);
            value = "seeded";
          } else if (step.type === "seedEvent") {
            events.put(step.event);
            value = "seeded";
          } else if (step.type === "setLimits") {
            runs.putLimits({ maxConcurrentLive: step.maxConcurrentLive });
            value = "set";
          } else if (step.type === "tryAdmit") {
            value = runs.admit(step.run);
          } else {
            ensureSweeper();
            if (step.now === undefined) throw new Error("sweep needs now");
            if (typeof sweeper!.sweep !== "function") throw new Error("sweeper.sweep is missing");
            value = sweeper!.sweep(step.now);
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        sweeper?.close?.();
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
