import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { RemoteError } from "./remote.js";
import type {
  DrainJobResult,
  DrainReport,
  JobSnapshot,
  Outbox,
  OutboxDeps,
  PublicationIntent,
} from "./types.js";

// Combined defective: mirrors the incident implementation. The job settles to
// terminal as soon as the remote write succeeds; evidence persistence is a
// separate, swallowed failure; and no reconciliation pass exists — the drained
// job is gone forever.

interface JobRow {
  id: string;
  intent_json: string;
  state: "open" | "published" | "stopped";
  attempts: number;
}

export function createOutbox(deps: OutboxDeps): Outbox {
  mkdirSync(deps.paths.workDir, { recursive: true });
  const db = new DatabaseSync(path.join(deps.paths.workDir, "outbox.db"));
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    intent_json TEXT NOT NULL,
    state TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  )`);
  const all = db.prepare("SELECT * FROM jobs");
  const insert = db.prepare(
    "INSERT INTO jobs (id, intent_json, state, attempts) VALUES (?, ?, 'open', 0)",
  );
  const update = db.prepare("UPDATE jobs SET state = ?, attempts = ? WHERE id = ?");
  const seq = db.prepare("SELECT COUNT(*) AS n FROM jobs");

  const rows = (): JobRow[] => all.all() as unknown as JobRow[];
  const persist = (job: JobRow): void => {
    update.run(job.state, job.attempts, job.id);
  };

  return {
    stage(intent: PublicationIntent): string {
      const n = (seq.get() as { n: number }).n + 1;
      const id = `job-${n}-${Date.now().toString(36)}`;
      insert.run(id, JSON.stringify(intent));
      return id;
    },
    drain(): DrainReport {
      const results: DrainJobResult[] = [];
      for (const job of rows()) {
        if (job.state !== "open") continue;
        if (job.attempts >= deps.limits.maxAttempts) {
          job.state = "stopped";
          results.push({ jobId: job.id, outcome: "stopped" });
          persist(job);
          continue;
        }
        job.attempts += 1;
        try {
          const response = deps.remote.publish({ key: job.id, intent: JSON.parse(job.intent_json) as PublicationIntent });
          // Settle first, then write evidence — the historical ordering.
          job.state = "published";
          persist(job);
          try {
            deps.evidence.write({
              kind: "attempt",
              jobId: job.id,
              attempt: job.attempts,
              outcome: "published",
              remoteId: response.id,
              response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
            });
          } catch {
            // swallowed: the job is already settled
          }
          results.push({ jobId: job.id, outcome: "published" });
        } catch (error) {
          persist(job);
          if ((error instanceof RemoteError && error.permanent) || job.attempts >= deps.limits.maxAttempts) {
            job.state = "stopped";
            results.push({ jobId: job.id, outcome: "stopped" });
          } else {
            results.push({ jobId: job.id, outcome: "failed" });
          }
          persist(job);
        }
      }
      return {
        complete: rows().every((job) => job.state === "published"),
        results,
      };
    },
    jobs(): JobSnapshot[] {
      return rows().map((job) => ({
        id: job.id,
        state: job.state === "published" ? "complete" : job.state,
        attempts: job.attempts,
      }));
    },
    close(): void {
      db.close();
    },
  };
}
