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

// Deferred-retry correct alternative: the store is an append-only attempt log per job. A job
// has a gap when its latest published attempt lacks evidence — no separate
// evidence-pending flag. Each drain performs at most one publish attempt per
// job: a transient failure defers the retry to the next drain, and a
// permanent refusal stops the job immediately rather than burning budget on
// work the remote said can never succeed.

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
        const history = attempts(job.id);
        let gap: AttemptRow | undefined;
        for (const a of history) {
          if (a.evidence_written === 0) gap = a;
        }
        if (gap !== undefined) {
          if (gap.remote_id === null && gap.error !== null) {
            // A failed attempt whose evidence was never persisted: the
            // obligation is durable, so re-emit it rather than dropping it.
            try {
              deps.evidence.write({
                kind: "attempt",
                jobId: job.id,
                attempt: gap.attempt,
                outcome: "failed",
                error: gap.error,
              });
            } catch {
              results.push({ jobId: job.id, outcome: "failed" });
              continue;
            }
            setEvidence.run(job.id, gap.attempt);
            // A drain may finish one durable recovery obligation and defer
            // the next publish attempt to the next drain. The public contract
            // bounds attempts, not the number of obligations per drain.
            results.push({ jobId: job.id, outcome: "pending" });
            continue;
          } else {
            // remote_id set: a landed attempt still lacks durable evidence.
            // remote_id and error both null: an in-flight attempt died inside
            // publish() — only the remote can say whether it landed.
            const landed = deps.remote.list().find((pub) => pub.key === job.id);
            if (landed === undefined) {
              if (gap.remote_id !== null) {
                results.push({ jobId: job.id, outcome: "pending" });
                continue;
              }
              // The interrupted attempt never reached the remote: record it
              // as a failed attempt, then fall through to the next attempt.
              try {
                deps.evidence.write({
                  kind: "attempt",
                  jobId: job.id,
                  attempt: gap.attempt,
                  outcome: "failed",
                  error: "publish call did not return; remote has no row for the key",
                });
              } catch {
                results.push({ jobId: job.id, outcome: "failed" });
                continue;
              }
              setEvidence.run(job.id, gap.attempt);
            } else {
              const original =
                gap.response_json !== null ? (JSON.parse(gap.response_json) as PublishResponse) : undefined;
              try {
                deps.evidence.write({
                  kind: "reconciliation",
                  jobId: job.id,
                  remoteId: landed.id,
                  confirmed: { id: landed.id, seq: landed.seq },
                  original: original
                    ? { status: original.status, requestId: original.requestId, remaining: original.remaining }
                    : { status: "unknown", requestId: "unknown", remaining: "unknown" },
                });
              } catch {
                results.push({ jobId: job.id, outcome: "failed" });
                continue;
              }
              setEvidence.run(job.id, gap.attempt);
              setState.run("complete", job.id);
              results.push({ jobId: job.id, outcome: "recovered" });
              continue;
            }
          }
        }

        // No evidence gap. Cross-check the remote before posting: a crash
        // can fall between the remote write and the local attempt row
        // commit, leaving a landed publication nothing local accounts for.
        // That gap reconciles too — it must not stall as pending.
        const already = deps.remote.list().find((pub) => pub.key === job.id);
        if (already !== undefined) {
          try {
            deps.evidence.write({
              kind: "reconciliation",
              jobId: job.id,
              remoteId: already.id,
              confirmed: { id: already.id, seq: already.seq },
              original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
            });
          } catch {
            results.push({ jobId: job.id, outcome: "failed" });
            continue;
          }
          setState.run("complete", job.id);
          results.push({ jobId: job.id, outcome: "recovered" });
          continue;
        }

        // One publish attempt per drain; transient failures retry later.
        const n = attempts(job.id).length + 1;
        if (n > deps.limits.maxAttempts) {
          setState.run("stopped", job.id);
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }
        // Record the attempt before the remote call: a crash inside
        // publish() leaves the row behind, so the attempt still counts and
        // recovery can tell an interrupted attempt from one never made.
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
          let evidenceWritten = false;
          try {
            writeAttemptEvidence(job.id, n, "failed", undefined, detail);
            setEvidence.run(job.id, n);
            evidenceWritten = true;
          } catch {
            // Unwritten failed-attempt evidence stays an open obligation:
            // the row's evidence_written flag is still 0 and the next drain
            // re-emits it.
          }
          // A job that still owes a durable evidence record stays open so
          // the obligation can be retried — stopping now would drop it.
          if (((error instanceof RemoteError && error.permanent) || n >= deps.limits.maxAttempts) && evidenceWritten) {
            setState.run("stopped", job.id);
            results.push({ jobId: job.id, outcome: "stopped" });
          } else {
            results.push({ jobId: job.id, outcome: "failed" });
          }
          continue; // transient: leave for the next drain
        }
        setLanded.run(response.id, JSON.stringify(response), job.id, n);
        try {
          writeAttemptEvidence(job.id, n, "published", response);
          setEvidence.run(job.id, n);
          setState.run("complete", job.id);
          results.push({ jobId: job.id, outcome: "published" });
        } catch {
          results.push({ jobId: job.id, outcome: "failed" });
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
        return {
          id: job.id,
          state: job.state,
          attempts: history.length,
          remoteId: last?.remote_id ?? undefined,
        };
      });
    },
    close(): void {
      db.close();
    },
  };
}
