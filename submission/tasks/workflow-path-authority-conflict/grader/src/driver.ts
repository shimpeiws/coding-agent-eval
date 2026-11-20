import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  GraderAuditJournal,
  GraderIssueStore,
  GraderPatchSanitizer,
  GraderPolicyBook,
  GraderVerifier,
  type IssueSpec,
  type PolicyException,
  type PolicyRule,
} from "./fakes.js";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's lane runner, so
 * scenario restarts are real process boundaries: durable state must
 * live in the provided stores, and everything in memory is dropped on
 * exit.
 */

interface Step {
  type: "seedIssue" | "seedRule" | "seedException" | "seedVerifyFailure" | "execute";
  issue?: unknown;
  rule?: unknown;
  exception?: unknown;
  count?: unknown;
  issueId?: string;
}

interface Command {
  workspaceDir: string;
  dirs: {
    issues: string;
    policy: string;
    work: string;
    applies: string;
    verifier: string;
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
  createLaneRunner?: (deps: unknown) => {
    execute?: (issueId: string) => unknown;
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
    const missing = ["createLaneRunner"].filter(
      (name) => typeof mod[name as keyof SubmissionModule] !== "function",
    );
    if (missing.length > 0) {
      steps.push({ ok: false, error: `submission does not export required API: ${missing.join(", ")}` });
    } else {
      // Grader-owned canonical fakes: the submission only supplies the
      // lane decision logic; it cannot weaken the surfaces the grader
      // observes by tampering with its own fake classes.
      const issues = new GraderIssueStore(cmd.dirs.issues);
      const policy = new GraderPolicyBook(cmd.dirs.policy);
      const sanitizer = new GraderPatchSanitizer(cmd.dirs.work, cmd.dirs.applies, policy);
      const verifier = new GraderVerifier(cmd.dirs.work, cmd.dirs.verifier);
      const journal = new GraderAuditJournal(cmd.dirs.journal);

      let runner: ReturnType<NonNullable<SubmissionModule["createLaneRunner"]>> | undefined;
      const ensureRunner = (): void => {
        if (runner !== undefined) return;
        runner = mod.createLaneRunner!({
          issues,
          policy,
          sanitizer,
          verifier,
          journal,
          paths: { workDir: cmd.dirs.work },
        });
      };
      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "seedIssue") {
            issues.put(step.issue as IssueSpec);
            value = "seeded";
          } else if (step.type === "seedRule") {
            policy.putRule(step.rule as PolicyRule);
            value = "seeded";
          } else if (step.type === "seedException") {
            policy.putException(step.exception as PolicyException);
            value = "seeded";
          } else if (step.type === "seedVerifyFailure") {
            verifier.failNext(step.count as number);
            value = "seeded";
          } else {
            ensureRunner();
            if (typeof runner!.execute !== "function") throw new Error("runner.execute is missing");
            value = runner!.execute(step.issueId as string);
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
      try {
        runner?.close?.();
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
