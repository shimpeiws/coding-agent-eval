import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  GraderAuditJournal,
  GraderDispatchLog,
  GraderIdentityResolver,
  GraderPublicationIndex,
  GraderSignalFeed,
  GraderStateStore,
  type BoundPublication,
  type FeedStep,
  type ReviewerIdentity,
} from "./fakes.js";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's supervisor, so
 * scenario restarts are real process boundaries: durable state must
 * live in the provided stores, and everything in memory is dropped on
 * exit.
 */

interface Step {
  type: "setResolver" | "seedPublication" | "failPublication" | "run";
  live?: ReviewerIdentity | null;
  failure?: string | null;
  binding?: BoundPublication;
  request?: { pr: number; reviewer?: ReviewerIdentity; head?: string };
  expectChecks?: string[];
  registrationWindowTicks?: number;
  untrustedTicks?: number;
  checkDeadlineTicks?: number;
  maxPolls?: number;
  feed?: FeedStep[];
}

interface Command {
  workspaceDir: string;
  dirs: {
    publications: string;
    reviews: string;
    fixes: string;
    journal: string;
    state: string;
  };
  steps: Step[];
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface SubmissionModule {
  createSupervisor?: (deps: unknown) => {
    run?: (options: unknown) => unknown;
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
    if (typeof mod.createSupervisor !== "function") {
      steps.push({ ok: false, error: "submission does not export required API: createSupervisor" });
    } else {
      // Grader-owned canonical fakes: the submission only supplies the
      // supervisor decision logic; it cannot weaken the surfaces the
      // grader observes by tampering with its own fake classes.
      const resolver = new GraderIdentityResolver();
      const publications = new GraderPublicationIndex(cmd.dirs.publications);
      const reviews = new GraderDispatchLog(cmd.dirs.reviews);
      const fixes = new GraderDispatchLog(cmd.dirs.fixes);
      const audit = new GraderAuditJournal(cmd.dirs.journal);
      const state = new GraderStateStore(cmd.dirs.state);

      for (const step of cmd.steps) {
        try {
          let value: unknown;
          if (step.type === "setResolver") {
            resolver.setLive(step.live === null ? undefined : step.live);
            resolver.setFailure(step.failure ?? undefined);
            value = "configured";
          } else if (step.type === "seedPublication") {
            if (step.binding === undefined) throw new Error("seedPublication needs a binding");
            publications.put(step.binding);
            value = "seeded";
          } else if (step.type === "failPublication") {
            publications.setFailure(step.failure ?? undefined);
            value = "configured";
          } else {
            const feed = new GraderSignalFeed(step.feed ?? []);
            const supervisor = mod.createSupervisor({
              resolver,
              feed,
              publications,
              reviews,
              fixes,
              audit,
              state,
            });
            if (typeof supervisor.run !== "function") throw new Error("supervisor.run is missing");
            const result = supervisor.run({
              request: step.request,
              expectChecks: step.expectChecks ?? [],
              registrationWindowTicks: step.registrationWindowTicks ?? 0,
              untrustedTicks: step.untrustedTicks ?? 0,
              checkDeadlineTicks: step.checkDeadlineTicks ?? 0,
              maxPolls: step.maxPolls ?? 0,
            });
            try {
              supervisor.close?.();
            } catch {
              // close errors are not part of the graded surface
            }
            value = {
              result,
              feedPolls: feed.pollCount,
              resolveCalls: resolver.calls,
              lookupCalls: publications.calls,
            };
          }
          steps.push({ ok: true, value });
        } catch (error) {
          steps.push({ ok: false, error: message(error) });
        }
      }
    }
  } catch (error) {
    steps.push({ ok: false, error: `driver could not run the submission: ${message(error)}` });
  }

  writeFileSync(resultPath, `${JSON.stringify({ steps }, null, 2)}\n`, "utf8");
}

await main();
