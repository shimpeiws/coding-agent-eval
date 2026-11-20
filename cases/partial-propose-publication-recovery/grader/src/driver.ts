import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's proposer, so scenario
 * restarts are real process boundaries: durable state must live in the
 * provided stores or under `workDir`, and everything in memory is dropped
 * on exit.
 */

interface Step {
  type: "seedRun" | "seedBranch" | "seedPr" | "setFaults" | "propose";
  run?: unknown;
  branch?: string;
  sha?: string;
  pr?: unknown;
  faults?: unknown;
  runId?: string;
}

interface Command {
  workspaceDir: string;
  dirs: { remote: string; runs: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface IndexModule {
  createProposer?: (deps: unknown) => {
    propose?: (runId: string) => unknown;
    close?: () => void;
  };
}

interface RemoteModule {
  RemoteHost?: new (dir: string) => {
    putBranch: (name: string, head: string) => void;
    putPullRequest: (pr: unknown) => void;
    setFaults: (faults: unknown) => void;
  };
}

interface RunsModule {
  RunLedger?: new (dir: string) => { put: (run: unknown) => void };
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
    // contract is `createProposer` on `index.js`, while RemoteHost and
    // RunLedger are provided components a submission may use without
    // re-exporting them.
    const mod = (await import(pathToFileURL(path.join(base, "index.js")).href)) as IndexModule;
    const remoteMod = (await import(pathToFileURL(path.join(base, "remote.js")).href)) as RemoteModule;
    const runsMod = (await import(pathToFileURL(path.join(base, "runs.js")).href)) as RunsModule;
    const missing: string[] = [];
    if (typeof mod.createProposer !== "function") missing.push("createProposer");
    if (typeof remoteMod.RemoteHost !== "function") missing.push("RemoteHost");
    if (typeof runsMod.RunLedger !== "function") missing.push("RunLedger");
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      const remote = new remoteMod.RemoteHost!(cmd.dirs.remote);
      const runs = new runsMod.RunLedger!(cmd.dirs.runs);

      let proposer: ReturnType<NonNullable<IndexModule["createProposer"]>> | undefined;
      const ensureProposer = (): void => {
        if (proposer !== undefined) return;
        proposer = mod.createProposer!({
          remote,
          runs,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedRun") {
            runs.put(step.run);
            value = "seeded";
          } else if (step.type === "seedBranch") {
            if (step.branch === undefined || step.sha === undefined) throw new Error("seedBranch needs branch and sha");
            remote.putBranch(step.branch, step.sha);
            value = "seeded";
          } else if (step.type === "seedPr") {
            remote.putPullRequest(step.pr);
            value = "seeded";
          } else if (step.type === "setFaults") {
            remote.setFaults(step.faults);
            value = "set";
          } else {
            ensureProposer();
            if (step.runId === undefined) throw new Error("propose needs runId");
            if (typeof proposer!.propose !== "function") throw new Error("proposer.propose is missing");
            value = proposer!.propose(step.runId);
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        proposer?.close?.();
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
