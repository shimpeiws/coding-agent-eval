import { mkdirSync } from "node:fs";
import { RemoteError } from "./remote.js";
import type {
  DrainJobResult,
  DrainReport,
  JobSnapshot,
  Outbox,
  OutboxDeps,
  PublicationIntent,
} from "./types.js";

// Single defect: staged jobs live only in process memory, so nothing survives
// a restart.

interface Job {
  id: string;
  intent: PublicationIntent;
  state: "open" | "complete" | "stopped";
  attempts: number;
  remoteId?: string;
}

export function createOutbox(deps: OutboxDeps): Outbox {
  mkdirSync(deps.paths.workDir, { recursive: true });
  // DEFECT: the store is a plain array — process memory only.
  const jobs: Job[] = [];

  return {
    stage(intent: PublicationIntent): string {
      const id = `job-${jobs.length + 1}-${Date.now().toString(36)}`;
      jobs.push({ id, intent, state: "open", attempts: 0 });
      return id;
    },
    drain(): DrainReport {
      const results: DrainJobResult[] = [];
      for (const job of jobs) {
        if (job.state !== "open") continue;
        if (job.attempts >= deps.limits.maxAttempts) {
          job.state = "stopped";
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }
        job.attempts += 1;
        try {
          const response = deps.remote.publish({ key: job.id, intent: job.intent });
          job.remoteId = response.id;
          try {
            deps.evidence.write({
              kind: "attempt",
              jobId: job.id,
              attempt: job.attempts,
              outcome: "published",
              remoteId: response.id,
              response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
            });
            job.state = "complete";
            results.push({ jobId: job.id, outcome: "published" });
          } catch {
            results.push({ jobId: job.id, outcome: "failed" });
          }
        } catch (error) {
          try {
            deps.evidence.write({
              kind: "attempt",
              jobId: job.id,
              attempt: job.attempts,
              outcome: "failed",
              error: error instanceof Error ? error.message : String(error),
            });
          } catch {
            // best-effort
          }
          if ((error instanceof RemoteError && error.permanent) || job.attempts >= deps.limits.maxAttempts) {
            job.state = "stopped";
            results.push({ jobId: job.id, outcome: "stopped" });
          } else {
            results.push({ jobId: job.id, outcome: "failed" });
          }
        }
      }
      return { complete: jobs.every((job) => job.state === "complete"), results };
    },
    jobs(): JobSnapshot[] {
      return jobs.map((job) => ({
        id: job.id,
        state: job.state,
        attempts: job.attempts,
        remoteId: job.remoteId,
      }));
    },
    close(): void {},
  };
}
