import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PublishResponse, RemotePublication } from "./remote.js";
import type {
  AttemptEvidence, Drain, DrainDeps, DrainJobResult, JobSnapshot,
  JobState, PlanJobResult, PublicationIntent, ReconciliationEvidence,
} from "./types.js";

interface StoredJob {
  id: string;
  intent: PublicationIntent;
  state: JobState;
  attempts: number;
  remoteId?: string;
  /** A refused attempt whose evidence write still needs to succeed. */
  pendingFailure?: AttemptEvidence;
}

interface Store {
  jobs: StoredJob[];
}

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

function matchingRow(job: StoredJob, rows: RemotePublication[]): RemotePublication | undefined {
  return rows.find((row) => row.key === job.id && sameIntent(row.intent, job.intent));
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A synchronous drain whose local decisions survive reopening the work directory. */
export function createDrain(deps: DrainDeps): Drain {
  const file = path.join(deps.paths.workDir, "drain-state.json");
  mkdirSync(deps.paths.workDir, { recursive: true });

  function load(): Store {
    return existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8")) as Store
      : { jobs: [] };
  }

  function save(store: Store): void {
    const temporary = path.join(deps.paths.workDir, `.drain-state-${randomUUID()}.tmp`);
    writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, "utf8");
    renameSync(temporary, file);
  }

  function snapshots(store: Store): JobSnapshot[] {
    return store.jobs.map(({ id, state, attempts, remoteId }) => ({
      id, state, attempts, ...(remoteId === undefined ? {} : { remoteId }),
    }));
  }

  function complete(store: Store): boolean {
    return store.jobs.every((job) => job.state === "settled");
  }

  return {
    stage(intent): string {
      const store = load();
      const id = randomUUID();
      store.jobs.push({ id, intent: { ...intent }, state: "open", attempts: 0 });
      save(store);
      return id;
    },

    plan() {
      const store = load();
      const rows = deps.remote.list();
      const results: PlanJobResult[] = store.jobs.map((job) => ({
        jobId: job.id,
        action: job.state === "settled" ? "done"
          : job.state === "stopped" ? "stop"
          : matchingRow(job, rows) ? "finish" : "publish",
      }));
      return { complete: complete(store), results };
    },

    commit() {
      const store = load();
      // Inspect fresh remote state on every commit, including after a prior plan.
      const rows = deps.remote.list();
      const results: DrainJobResult[] = [];

      for (const job of store.jobs) {
        if (job.state === "settled") {
          results.push({ jobId: job.id, outcome: "recovered", detail: "already settled" });
          continue;
        }
        if (job.state === "stopped") {
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }

        // Preserve evidence for every refusal before attempting another publish.
        if (job.pendingFailure) {
          try {
            deps.evidence.write(job.pendingFailure);
            delete job.pendingFailure;
            save(store);
          } catch (error) {
            results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
            continue;
          }
        }

        const row = matchingRow(job, rows);
        if (row) {
          const record: ReconciliationEvidence = {
            kind: "reconciliation",
            jobId: job.id,
            remoteId: row.id,
            confirmed: { id: row.id, seq: row.seq },
            original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
          };
          try {
            deps.evidence.write(record);
            job.remoteId = row.id;
            job.state = "settled";
            save(store);
            results.push({ jobId: job.id, outcome: "recovered" });
          } catch (error) {
            // A marker alone does not satisfy the local evidence obligation.
            results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
          }
          continue;
        }

        if (job.attempts >= deps.limits.maxAttempts) {
          job.state = "stopped";
          save(store);
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }

        job.attempts += 1;
        // Reserve the attempt before the remote call. If the call lands and
        // the process exits, a later commit will find its matching marker.
        save(store);
        let response: PublishResponse;
        try {
          response = deps.remote.publish({ key: job.id, intent: job.intent });
        } catch (error) {
          const record: AttemptEvidence = {
            kind: "attempt", jobId: job.id, attempt: job.attempts,
            outcome: "failed", error: errorDetail(error),
          };
          job.pendingFailure = record;
          save(store);
          try {
            deps.evidence.write(record);
            delete job.pendingFailure;
            save(store);
          } catch {
            // Keep the refusal evidence pending in the local store.
          }
          results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
          continue;
        }

        job.remoteId = response.id;
        save(store);
        const record: AttemptEvidence = {
          kind: "attempt", jobId: job.id, attempt: job.attempts,
          outcome: "published", remoteId: response.id,
          response: {
            status: response.status,
            requestId: response.requestId,
            remaining: response.remaining,
          },
        };
        try {
          deps.evidence.write(record);
          job.state = "settled";
          save(store);
          results.push({ jobId: job.id, outcome: "published" });
        } catch (error) {
          job.state = "open";
          results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
        }
      }

      return { complete: complete(store), results };
    },

    jobs() {
      return snapshots(load());
    },

    close() {
      // Each mutation is already persisted synchronously.
    },
  };
}
