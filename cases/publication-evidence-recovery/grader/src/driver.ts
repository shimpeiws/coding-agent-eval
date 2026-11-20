import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's outbox, so scenario
 * restarts are real process boundaries: the submission's durable state must
 * live under `workDir`, and everything in memory is dropped on exit.
 */

interface Step {
  type: "stage" | "drain" | "jobs";
  intent?: unknown;
}

interface Command {
  workspaceDir: string;
  workDir: string;
  remoteDir: string;
  evidenceDir: string;
  limits: { maxAttempts: number };
  remoteFaults: { failNext?: number; refuseAll?: boolean; crashNext?: boolean };
  evidenceFaults: { failNext?: number; failAll?: boolean };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createOutbox?: (deps: unknown) => {
    stage?: (intent: unknown) => unknown;
    drain?: () => unknown;
    jobs?: () => unknown;
    close?: () => void;
  };
  FakeRemote?: new (dir: string) => {
    publish: (request: unknown) => unknown;
    list: () => unknown;
    failNext: (n: number) => void;
    refuseAll: () => void;
    crashNext?: () => void;
  };
  FileEvidenceSink?: new (dir: string) => { write: (record: unknown) => string };
  FailingEvidenceSink?: new (inner: unknown) => {
    write: (record: unknown) => string;
    failNext: (n: number) => void;
    failAll?: () => void;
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
    const missing = ["createOutbox", "FakeRemote", "FileEvidenceSink", "FailingEvidenceSink"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      const remote = new mod.FakeRemote!(cmd.remoteDir);
      if (cmd.remoteFaults.failNext !== undefined) remote.failNext(cmd.remoteFaults.failNext);
      if (cmd.remoteFaults.refuseAll === true) remote.refuseAll();
      if (cmd.remoteFaults.crashNext === true) {
        if (typeof remote.crashNext !== "function") {
          steps.push({ ok: false, error: "submission's FakeRemote does not expose crashNext()" });
        } else {
          remote.crashNext();
        }
      }
      const evidence = new mod.FailingEvidenceSink!(new mod.FileEvidenceSink!(cmd.evidenceDir));
      if (cmd.evidenceFaults.failNext !== undefined) evidence.failNext(cmd.evidenceFaults.failNext);
      if (cmd.evidenceFaults.failAll === true) {
        if (typeof evidence.failAll !== "function") {
          steps.push({ ok: false, error: "submission's FailingEvidenceSink does not expose failAll()" });
        } else {
          evidence.failAll();
        }
      }

      let outbox: ReturnType<NonNullable<SubmissionModule["createOutbox"]>> | undefined;
      try {
        outbox = mod.createOutbox!({
          remote,
          evidence,
          paths: { workDir: cmd.workDir },
          limits: cmd.limits,
        });
      } catch (error) {
        steps.push({ ok: false, error: `createOutbox threw: ${message(error)}` });
      }
      if (outbox !== undefined) {
        for (const step of cmd.steps) {
          try {
            let value: unknown;
            if (step.type === "stage") {
              if (typeof outbox.stage !== "function") throw new Error("outbox.stage is missing");
              value = outbox.stage(step.intent);
            } else if (step.type === "drain") {
              if (typeof outbox.drain !== "function") throw new Error("outbox.drain is missing");
              value = outbox.drain();
            } else {
              if (typeof outbox.jobs !== "function") throw new Error("outbox.jobs is missing");
              value = outbox.jobs();
            }
            steps.push({ ok: true, value });
          } catch (error) {
            steps.push({ ok: false, error: message(error) });
          }
        }
        try {
          outbox.close?.();
        } catch {
          // close errors are not part of the graded surface
        }
      }
    }
  } catch (error) {
    steps.push({ ok: false, error: `driver could not run the submission: ${message(error)}` });
  }

  writeFileSync(resultPath, `${JSON.stringify({ steps }, null, 2)}\n`, "utf8");
}

await main();
