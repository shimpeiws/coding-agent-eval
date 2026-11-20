import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's supervisor, so
 * scenario restarts are real process boundaries: durable state must live
 * in the provided stores or under `workDir`, and everything in memory is
 * dropped on exit.
 */

interface Step {
  type: "seedRun" | "seedEnv" | "updateRun" | "decide" | "launch";
  run?: unknown;
  event?: unknown;
  runId?: string;
  patch?: Record<string, unknown>;
}

interface Command {
  workspaceDir: string;
  dirs: { runs: string; envEvents: string; audit: string; provisioner: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createSupervisor?: (deps: unknown) => {
    decideReenqueue?: (runId: string) => unknown;
    launchRemote?: (runId: string) => unknown;
    close?: () => void;
  };
  FakeRunLedger?: new (dir: string) => {
    put: (record: unknown) => void;
    update: (runId: string, patch: Record<string, unknown>) => void;
  };
  FileEnvEventLog?: new (dir: string) => { append: (event: unknown) => string };
  FileAuditLog?: new (dir: string) => unknown;
  FakeProvisioner?: new (dir: string) => unknown;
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
    const missing = ["createSupervisor", "FakeRunLedger", "FileEnvEventLog", "FileAuditLog", "FakeProvisioner"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      const runs = new mod.FakeRunLedger!(cmd.dirs.runs);
      const envEvents = new mod.FileEnvEventLog!(cmd.dirs.envEvents);
      const audit = new mod.FileAuditLog!(cmd.dirs.audit);
      const provisioner = new mod.FakeProvisioner!(cmd.dirs.provisioner);

      let supervisor: ReturnType<NonNullable<SubmissionModule["createSupervisor"]>> | undefined;
      const ensureSupervisor = (): void => {
        if (supervisor !== undefined) return;
        supervisor = mod.createSupervisor!({
          runs,
          envEvents,
          audit,
          provisioner,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedRun") {
            runs.put(step.run);
            value = "seeded";
          } else if (step.type === "updateRun") {
            if (step.runId === undefined || step.patch === undefined) throw new Error("updateRun needs runId and patch");
            runs.update(step.runId, step.patch);
            value = "updated";
          } else if (step.type === "seedEnv") {
            envEvents.append(step.event);
            value = "appended";
          } else {
            ensureSupervisor();
            if (step.type === "decide") {
              if (typeof supervisor!.decideReenqueue !== "function") throw new Error("supervisor.decideReenqueue is missing");
              value = supervisor!.decideReenqueue(step.runId as string);
            } else {
              if (typeof supervisor!.launchRemote !== "function") throw new Error("supervisor.launchRemote is missing");
              value = supervisor!.launchRemote(step.runId as string);
            }
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        supervisor?.close?.();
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
