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

// Single defect: an evidence-write failure after a successful publication is
// treated as a successful completion — the job settles, no obligation remains,
// and recovery finds nothing.

interface JobRow {
  id: string;
  intent_json: string;
  state: "open" | "complete" | "stopped";
  attempts: number;
  remote_id: string | null;
  response_json: string | null;
  pending_evidence_json: string | null;
}

interface Response {
  status: number;
  requestId: string;
  remaining: number;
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
    pending_evidence_json TEXT
  )`);
  const all = db.prepare("SELECT * FROM jobs");
  const insert = db.prepare(
    "INSERT INTO jobs (id, intent_json, state, attempts) VALUES (?, ?, 'open', 0)",
  );
  const update = db.prepare(
    "UPDATE jobs SET state = ?, attempts = ?, remote_id = ?, response_json = ?, pending_evidence_json = ? WHERE id = ?",
  );
  const seq = db.prepare("SELECT COUNT(*) AS n FROM jobs");

  const rows = (): JobRow[] => all.all() as unknown as JobRow[];
  const persist = (job: JobRow): void => {
    update.run(job.state, job.attempts, job.remote_id, job.response_json, job.pending_evidence_json, job.id);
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
        if (job.pending_evidence_json !== null) {
          try {
            deps.evidence.write(JSON.parse(job.pending_evidence_json) as Parameters<typeof deps.evidence.write>[0]);
            job.pending_evidence_json = null;
          } catch {
            results.push({ jobId: job.id, outcome: "failed" });
            persist(job);
            continue;
          }
        }
        // Reconcile first: never repost a key the remote already has.
        const landed = deps.remote.list().find((pub) => pub.key === job.id);
        if (landed !== undefined) {
          try {
            const response = job.response_json !== null ? (JSON.parse(job.response_json) as Response) : undefined;
            deps.evidence.write({
              kind: "reconciliation",
              jobId: job.id,
              remoteId: landed.id,
              confirmed: { id: landed.id, seq: landed.seq },
              original: response ?? { status: "unknown", requestId: "unknown", remaining: "unknown" },
            });
            job.state = "complete";
            results.push({ jobId: job.id, outcome: "recovered" });
          } catch {
            results.push({ jobId: job.id, outcome: "failed" });
          }
          persist(job);
          continue;
        }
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
            // DEFECT: swallowed, and the job still settles below.
          }
          job.state = "complete";
          results.push({ jobId: job.id, outcome: "published" });
          persist(job);
        } catch (error) {
          persist(job);
          const failureRecord = {
            kind: "attempt" as const,
            jobId: job.id,
            attempt: job.attempts,
            outcome: "failed" as const,
            error: error instanceof Error ? error.message : String(error),
          };
          try {
            deps.evidence.write(failureRecord);
          } catch {
            job.pending_evidence_json = JSON.stringify(failureRecord);
          }
          // Stopping while the failed attempt's record is still unwritten
          // would drop a durable obligation — stay open and retry it.
          if (((error instanceof RemoteError && error.permanent) || job.attempts >= deps.limits.maxAttempts) && job.pending_evidence_json === null) {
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
