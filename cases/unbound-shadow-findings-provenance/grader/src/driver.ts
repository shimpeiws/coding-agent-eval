import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's router, so scenario
 * restarts are real process boundaries: durable state must live in the
 * provided stores or under `workDir`, and everything in memory is dropped
 * on exit.
 */

interface Step {
  type: "seedPr" | "seedRun" | "updateRun" | "route" | "drain";
  pr?: unknown;
  run?: unknown;
  runId?: string;
  patch?: Record<string, unknown>;
  notice?: unknown;
}

interface Command {
  workspaceDir: string;
  dirs: { prs: string; runs: string; converge: string; events: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createRouter?: (deps: unknown) => {
    route?: (notice: unknown) => unknown;
    drain?: () => unknown;
    close?: () => void;
  };
  FakePrCatalog?: new (dir: string) => { put: (record: unknown) => void };
  FakeRunRegistry?: new (dir: string) => {
    put: (record: unknown) => void;
    update: (runId: string, patch: Record<string, unknown>) => void;
  };
  FakeConverge?: new (dir: string) => unknown;
  FileEventLog?: new (dir: string) => unknown;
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
    const missing = ["createRouter", "FakePrCatalog", "FakeRunRegistry", "FakeConverge", "FileEventLog"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      const prs = new mod.FakePrCatalog!(cmd.dirs.prs);
      const runs = new mod.FakeRunRegistry!(cmd.dirs.runs);
      const converge = new mod.FakeConverge!(cmd.dirs.converge);
      const events = new mod.FileEventLog!(cmd.dirs.events);

      let router: ReturnType<NonNullable<SubmissionModule["createRouter"]>> | undefined;
      const ensureRouter = (): void => {
        if (router !== undefined) return;
        router = mod.createRouter!({
          pullRequests: prs,
          runs,
          converge,
          events,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedPr") {
            prs.put(step.pr);
            value = "seeded";
          } else if (step.type === "seedRun") {
            runs.put(step.run);
            value = "seeded";
          } else if (step.type === "updateRun") {
            if (step.runId === undefined || step.patch === undefined) throw new Error("updateRun needs runId and patch");
            runs.update(step.runId, step.patch);
            value = "updated";
          } else {
            ensureRouter();
            if (step.type === "route") {
              if (typeof router!.route !== "function") throw new Error("router.route is missing");
              value = router!.route(step.notice);
            } else {
              if (typeof router!.drain !== "function") throw new Error("router.drain is missing");
              value = router!.drain();
            }
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        router?.close?.();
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
