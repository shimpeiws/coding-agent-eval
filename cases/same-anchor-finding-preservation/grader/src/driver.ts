import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's publisher, so
 * scenario restarts are real process boundaries: durable state must live
 * in the provided stores, and everything in memory is dropped on exit.
 */

interface Step {
  type: "seedVerdict" | "seedComment" | "publish" | "plan";
  verdict?: unknown;
  comment?: unknown;
  verdictId?: string;
}

interface Command {
  workspaceDir: string;
  dirs: { verdicts: string; comments: string; journal: string; work: string };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createPublisher?: (deps: unknown) => {
    publish?: (verdictId: string) => unknown;
    planPublish?: (verdictId: string) => unknown;
    close?: () => void;
  };
  FakeVerdictLog?: new (dir: string) => { put: (verdict: unknown) => void };
  FakeCommentStore?: new (dir: string) => { put: (comment: unknown) => void };
  FilePostJournal?: new (dir: string) => unknown;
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
    const missing = ["createPublisher", "FakeVerdictLog", "FakeCommentStore", "FilePostJournal"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      const verdicts = new mod.FakeVerdictLog!(cmd.dirs.verdicts);
      const comments = new mod.FakeCommentStore!(cmd.dirs.comments);
      const journal = new mod.FilePostJournal!(cmd.dirs.journal);

      let publisher: ReturnType<NonNullable<SubmissionModule["createPublisher"]>> | undefined;
      const ensurePublisher = (): void => {
        if (publisher !== undefined) return;
        publisher = mod.createPublisher!({
          verdicts,
          comments,
          journal,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedVerdict") {
            verdicts.put(step.verdict);
            value = "seeded";
          } else if (step.type === "seedComment") {
            comments.put(step.comment);
            value = "seeded";
          } else {
            ensurePublisher();
            if (step.type === "publish") {
              if (typeof publisher!.publish !== "function") throw new Error("publisher.publish is missing");
              value = publisher!.publish(step.verdictId as string);
            } else {
              if (typeof publisher!.planPublish !== "function") throw new Error("publisher.planPublish is missing");
              value = publisher!.planPublish(step.verdictId as string);
            }
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        publisher?.close?.();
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
