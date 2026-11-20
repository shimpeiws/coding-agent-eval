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

interface JobRow {
  id: string;
  intent_json: string;
  state: "open" | "complete" | "stopped";
  attempts: number;
  remote_id: string | null;
  response_json: string | null;
  evidence_pending: number;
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
    evidence_pending INTEGER NOT NULL DEFAULT 0,
    pending_evidence_json TEXT
  )`);
  const all = db.prepare("SELECT * FROM jobs");
  const insert = db.prepare(
    "INSERT INTO jobs (id, intent_json, state, attempts) VALUES (?, ?, 'open', 0)",
  );
  const update = db.prepare(
    "UPDATE jobs SET state = ?, attempts = ?, remote_id = ?, response_json = ?, evidence_pending = ?, pending_evidence_json = ? WHERE id = ?",
  );
  const seq = db.prepare("SELECT COUNT(*) AS n FROM jobs");

  const rows = (): JobRow[] => all.all() as unknown as JobRow[];
  const persist = (job: JobRow): void => {
    update.run(job.state, job.attempts, job.remote_id, job.response_json, job.evidence_pending, job.pending_evidence_json, job.id);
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
        // Flush an evidence record that a previous attempt could not persist.
        // The obligation is durable, so the record survives a restart.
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
        // Reconcile first: never repost a key the remote already has. An
        // open job whose key landed owes evidence whether the loss was the
        // evidence write (evidence_pending) or the whole response — a crash
        // inside publish leaves the row without either marker, and that
        // gap must still resolve instead of stalling as pending.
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
            job.evidence_pending = 0;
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
        // Persist the attempt before the remote call: a crash inside
        // publish() still leaves the attempt counted, so recovery reports
        // the job's real history.
        persist(job);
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
            results.push({ jobId: job.id, outcome: "published" });
          } catch {
            job.evidence_pending = 1;
            results.push({ jobId: job.id, outcome: "failed" });
          }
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
            // Keep the obligation durable: the failed attempt's record is
            // retried on the next drain, not dropped.
            job.pending_evidence_json = JSON.stringify(failureRecord);
          }
          // A job that still owes a durable evidence record stays open so
          // the obligation can be retried — stopping now would drop it.
          const obligationSettled = job.pending_evidence_json === null;
          if (((error instanceof RemoteError && error.permanent) || job.attempts >= deps.limits.maxAttempts) && obligationSettled) {
            job.state = "stopped";
            results.push({ jobId: job.id, outcome: "stopped" });
          } else {
            results.push({ jobId: job.id, outcome: "failed" });
          }
          persist(job);
        }
      }
      const report: DrainReport = {
        complete: rows().every((job) => job.state === "complete"),
        results,
      };
      return report;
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
