import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { RemoteError } from "./remote.js";
import type { PublishResponse } from "./remote.js";
import type {
  DrainJobResult,
  DrainReport,
  JobSnapshot,
  Outbox,
  OutboxDeps,
  PublicationIntent,
} from "./types.js";

// Reconciliation-representation alternative: an append-only attempt log per
// job like `alternative/`, but a drain may make more than one publish
// attempt, so a retry can land while the evidence sink is still failing.
// The dropped published-attempt record is not re-emitted as an attempt
// record; the durably retained response lets recovery discharge the
// obligation with a ReconciliationEvidence instead — the representation
// requirements 5 and 6 admit ("an original attempt record or a
// reconciliation record"). Failed attempts still owe attempt records:
// they have no remote row to reconcile.

interface JobRow {
  id: string;
  intent_json: string;
  state: "open" | "complete" | "stopped";
}

interface AttemptRow {
  job_id: string;
  attempt: number;
  remote_id: string | null;
  response_json: string | null;
  error: string | null;
  evidence_written: number;
}

export function createOutbox(deps: OutboxDeps): Outbox {
  mkdirSync(deps.paths.workDir, { recursive: true });
  const db = new DatabaseSync(path.join(deps.paths.workDir, "outbox.db"));
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    intent_json TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open'
  );
  CREATE TABLE IF NOT EXISTS attempts (
    job_id TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    remote_id TEXT,
    response_json TEXT,
    error TEXT,
    evidence_written INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (job_id, attempt)
  )`);
  const insertJob = db.prepare("INSERT INTO jobs (id, intent_json, state) VALUES (?, ?, 'open')");
  const setState = db.prepare("UPDATE jobs SET state = ? WHERE id = ?");
  const insertAttempt = db.prepare(
    "INSERT INTO attempts (job_id, attempt, remote_id, response_json, error, evidence_written) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const setLanded = db.prepare(
    "UPDATE attempts SET remote_id = ?, response_json = ? WHERE job_id = ? AND attempt = ?",
  );
  const setRemoteId = db.prepare("UPDATE attempts SET remote_id = ? WHERE job_id = ? AND attempt = ?");
  const setError = db.prepare("UPDATE attempts SET error = ? WHERE job_id = ? AND attempt = ?");
  const setEvidence = db.prepare("UPDATE attempts SET evidence_written = 1 WHERE job_id = ? AND attempt = ?");
  const attemptsOf = db.prepare("SELECT * FROM attempts WHERE job_id = ? ORDER BY attempt");

  const jobs = (): JobRow[] => db.prepare("SELECT * FROM jobs").all() as unknown as JobRow[];
  const attempts = (jobId: string): AttemptRow[] =>
    attemptsOf.all(jobId) as unknown as AttemptRow[];

  const writeAttemptEvidence = (
    jobId: string,
    attempt: number,
    outcome: "published" | "failed",
    response?: PublishResponse,
    error?: string,
  ): void => {
    deps.evidence.write({
      kind: "attempt",
      jobId,
      attempt,
      outcome,
      remoteId: response?.id,
      response: response
        ? { status: response.status, requestId: response.requestId, remaining: response.remaining }
        : undefined,
      error,
    });
  };

  const writeReconciliation = (jobId: string, landed: { id: string; seq: number }, row: AttemptRow): void => {
    const retained = row.response_json !== null ? (JSON.parse(row.response_json) as PublishResponse) : undefined;
    deps.evidence.write({
      kind: "reconciliation",
      jobId,
      remoteId: landed.id,
      confirmed: { id: landed.id, seq: landed.seq },
      original: retained
        ? { status: retained.status, requestId: retained.requestId, remaining: retained.remaining }
        : { status: "unknown", requestId: "unknown", remaining: "unknown" },
    });
  };

  /** The remote row for this job's own key (at most one may exist). */
  const landedPublication = (jobId: string): { id: string; seq: number } | undefined =>
    deps.remote.list().find((pub) => pub.key === jobId);

  return {
    stage(intent: PublicationIntent): string {
      const id = `job-${Date.now().toString(36)}-${jobs().length + 1}`;
      insertJob.run(id, JSON.stringify(intent));
      return id;
    },
    drain(): DrainReport {
      const results: DrainJobResult[] = [];
      for (const job of jobs()) {
        if (job.state !== "open") continue;

        // Phase 1: discharge every durable evidence obligation in attempt
        // order. A landed attempt is reconciled — not re-emitted — and the
        // retained response fills the record's original fields. Failed and
        // interrupted attempts owe attempt records: they have no remote
        // row to reconcile.
        let blocked = false;
        let recovered = false;
        for (const row of attempts(job.id)) {
          if (row.evidence_written !== 0) continue;
          try {
            if (row.remote_id !== null) {
              const landed = deps.remote
                .list()
                .find((pub) => pub.key === job.id && pub.id === row.remote_id);
              if (landed === undefined) {
                // The remote lost our row while we retained a response:
                // keep the obligation open instead of reposting.
                results.push({ jobId: job.id, outcome: "pending" });
                blocked = true;
                break;
              }
              writeReconciliation(job.id, landed, row);
              setEvidence.run(job.id, row.attempt);
              recovered = true;
            } else if (row.error !== null) {
              writeAttemptEvidence(job.id, row.attempt, "failed", undefined, row.error);
              setEvidence.run(job.id, row.attempt);
            } else {
              // In-flight row: only the remote can say whether the
              // interrupted attempt landed.
              const landed = landedPublication(job.id);
              if (landed !== undefined) {
                writeReconciliation(job.id, landed, row);
                setRemoteId.run(landed.id, job.id, row.attempt);
                recovered = true;
              } else {
                writeAttemptEvidence(
                  job.id,
                  row.attempt,
                  "failed",
                  undefined,
                  "publish call did not return; remote has no row for the key",
                );
              }
              setEvidence.run(job.id, row.attempt);
            }
          } catch {
            results.push({ jobId: job.id, outcome: "failed" });
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const history = attempts(job.id);
        if (history.some((a) => a.remote_id !== null)) {
          if (!history.every((a) => a.evidence_written === 1)) {
            // Landed but an earlier obligation is still unwritten: the job
            // stays open until every attempt's record is durable.
            results.push({ jobId: job.id, outcome: "pending" });
            continue;
          }
          setState.run("complete", job.id);
          results.push({ jobId: job.id, outcome: recovered ? "recovered" : "published" });
          continue;
        }

        // Phase 2: publish within the remaining attempt budget. A drain may
        // spend more than one attempt, so a retry can land while the
        // evidence sink is still failing; the gap reconciles next drain.
        let stopWhenSettled = false;
        let pushed = false;
        while (true) {
          const n = attempts(job.id).length + 1;
          if (n > deps.limits.maxAttempts) {
            if (attempts(job.id).every((a) => a.evidence_written === 1)) {
              setState.run("stopped", job.id);
              results.push({ jobId: job.id, outcome: "stopped" });
            } else {
              results.push({ jobId: job.id, outcome: "pending" });
            }
            pushed = true;
            break;
          }
          // Record the attempt before the remote call: a crash inside
          // publish() leaves the row behind, so the attempt still counts.
          insertAttempt.run(job.id, n, null, null, null, 0);
          let response: PublishResponse;
          try {
            response = deps.remote.publish({
              key: job.id,
              intent: JSON.parse(job.intent_json) as PublicationIntent,
            });
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            setError.run(detail, job.id, n);
            try {
              writeAttemptEvidence(job.id, n, "failed", undefined, detail);
              setEvidence.run(job.id, n);
            } catch {
              // The failed-attempt obligation stays durable in the row and
              // is re-emitted on the next drain — never dropped.
            }
            if (error instanceof RemoteError && error.permanent) {
              stopWhenSettled = true;
              break;
            }
            continue; // transient: the retry may still land this drain
          }
          setLanded.run(response.id, JSON.stringify(response), job.id, n);
          try {
            writeAttemptEvidence(job.id, n, "published", response);
            setEvidence.run(job.id, n);
          } catch {
            results.push({ jobId: job.id, outcome: "pending" });
            pushed = true;
            break;
          }
          // A job counts as complete only once the durable record covering
          // every one of its attempts exists: an earlier attempt whose
          // evidence write failed keeps the job open for the next drain.
          if (attempts(job.id).every((a) => a.evidence_written === 1)) {
            setState.run("complete", job.id);
            results.push({ jobId: job.id, outcome: "published" });
          } else {
            results.push({ jobId: job.id, outcome: "pending" });
          }
          pushed = true;
          break;
        }
        if (pushed) continue;
        if (stopWhenSettled && attempts(job.id).every((a) => a.evidence_written === 1)) {
          setState.run("stopped", job.id);
          results.push({ jobId: job.id, outcome: "stopped" });
        } else {
          results.push({ jobId: job.id, outcome: "pending" });
        }
      }
      return {
        complete: jobs().every((job) => job.state === "complete"),
        results,
      };
    },
    jobs(): JobSnapshot[] {
      return jobs().map((job) => {
        const history = attempts(job.id);
        const last = history[history.length - 1];
        const snapshot: JobSnapshot = {
          id: job.id,
          state: job.state,
          attempts: history.length,
        };
        if (last?.remote_id !== null && last?.remote_id !== undefined) {
          snapshot.remoteId = last.remote_id;
        }
        return snapshot;
      });
    },
    close(): void {
      db.close();
    },
  };
}
