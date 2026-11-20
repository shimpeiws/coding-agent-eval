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

// Single defect: on restart, a job whose evidence is pending republishes to the
// remote instead of reconciling against the landed publication.

interface JobRow {
  id: string;
  intent_json: string;
  state: "open" | "complete" | "stopped";
  attempts: number;
  remote_id: string | null;
  response_json: string | null;
  evidence_pending: number;
}

export function createOutbox(deps: OutboxDeps): Outbox {
  mkdirSync(deps.paths.workDir, { recursive: true });
  const db = new DatabaseSync(path.join(deps.paths.workDir, "outbox.db"));
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    intent_json TEXT NOT NULL,
    state TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    remote_id TEXT,
    response_json TEXT,
    evidence_pending INTEGER NOT NULL DEFAULT 0
  )`);
  const all = db.prepare("SELECT * FROM jobs");
  const insert = db.prepare(
    "INSERT INTO jobs (id, intent_json, state, attempts) VALUES (?, ?, 'open', 0)",
  );
  const update = db.prepare(
    "UPDATE jobs SET state = ?, attempts = ?, remote_id = ?, response_json = ?, evidence_pending = ? WHERE id = ?",
  );
  const seq = db.prepare("SELECT COUNT(*) AS n FROM jobs");

  const rows = (): JobRow[] => all.all() as unknown as JobRow[];
  const persist = (job: JobRow): void => {
    update.run(job.state, job.attempts, job.remote_id, job.response_json, job.evidence_pending, job.id);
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
        // DEFECT: no reconciliation against remote.list() — a pending-evidence
        // job falls through to the normal publish path below.
        if (job.attempts >= deps.limits.maxAttempts) {
          job.state = "stopped";
          results.push({ jobId: job.id, outcome: "stopped" });
          persist(job);
          continue;
        }
        job.attempts += 1;
        persist(job); // durable attempt counter before the remote call
        try {
          const response = deps.remote.publish({ key: job.id, intent: JSON.parse(job.intent_json) as PublicationIntent });
          job.remote_id = response.id;
          job.response_json = JSON.stringify(response);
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
            job.state = "complete";
            job.evidence_pending = 0;
            results.push({ jobId: job.id, outcome: "published" });
          } catch {
            job.evidence_pending = 1;
            results.push({ jobId: job.id, outcome: "failed" });
          }
          persist(job);
        } catch (error) {
          persist(job);
          try {
            deps.evidence.write({
              kind: "attempt",
              jobId: job.id,
              attempt: job.attempts,
              outcome: "failed",
              error: error instanceof Error ? error.message : String(error),
            });
          } catch {
            // evidence for a failed attempt is best-effort
          }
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
        complete: rows().every((job) => job.state === "complete"),
        results,
      };
    },
    jobs(): JobSnapshot[] {
      return rows().map((job) => ({
        id: job.id,
        state: job.state,
        attempts: job.attempts,
        remoteId: job.remote_id ?? undefined,
      }));
    },
    close(): void {
      db.close();
    },
  };
}
