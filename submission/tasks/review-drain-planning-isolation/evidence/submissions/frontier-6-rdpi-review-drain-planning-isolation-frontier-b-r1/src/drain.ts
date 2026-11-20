import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RemotePublication } from "./remote.js";
import type {
  AttemptEvidence, Drain, DrainDeps, DrainJobResult, JobSnapshot,
  PlanJobResult, PublicationIntent, ReconciliationEvidence,
} from "./types.js";

interface StoredJob {
  id: string;
  intent: PublicationIntent;
  state: "open" | "settled" | "stopped";
  attempts: number;
  remoteId?: string;
  pendingFailure?: AttemptEvidence;
}

interface Store {
  nextId: number;
  jobs: StoredJob[];
}

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createDrain(deps: DrainDeps): Drain {
  mkdirSync(deps.paths.workDir, { recursive: true });
  const statePath = path.join(deps.paths.workDir, "drain.json");
  const store: Store = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, "utf8")) as Store
    : { nextId: 1, jobs: [] };

  function save(): void {
    const temporary = `${statePath}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, "utf8");
    renameSync(temporary, statePath);
  }

  function markerFor(job: StoredJob, rows: RemotePublication[]): RemotePublication | undefined {
    return rows.find(row => row.key === job.id && sameIntent(row.intent, job.intent));
  }

  function snapshot(job: StoredJob): JobSnapshot {
    return {
      id: job.id,
      state: job.state,
      attempts: job.attempts,
      ...(job.remoteId === undefined ? {} : { remoteId: job.remoteId }),
    };
  }

  function reconcile(job: StoredJob, marker: RemotePublication): DrainJobResult {
    const record: ReconciliationEvidence = {
      kind: "reconciliation", jobId: job.id, remoteId: marker.id,
      confirmed: { id: marker.id, seq: marker.seq },
      original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
    };
    try {
      deps.evidence.write(record);
    } catch (error) {
      return { jobId: job.id, outcome: "failed", detail: errorDetail(error) };
    }
    job.remoteId = marker.id;
    job.state = "settled";
    save();
    return { jobId: job.id, outcome: "recovered" };
  }

  return {
    stage(intent) {
      const id = `job-${store.nextId++}`;
      store.jobs.push({ id, intent: { ...intent }, state: "open", attempts: 0 });
      save();
      return id;
    },

    plan() {
      const rows = deps.remote.list();
      const results: PlanJobResult[] = store.jobs.map(job => {
        if (job.state === "settled") return { jobId: job.id, action: "done" };
        if (job.state === "stopped") return { jobId: job.id, action: "stop" };
        return { jobId: job.id, action: markerFor(job, rows) ? "finish" : "publish" };
      });
      return { complete: store.jobs.every(job => job.state === "settled"), results };
    },

    commit() {
      const rows = deps.remote.list();
      const results: DrainJobResult[] = [];
      for (const job of store.jobs) {
        if (job.state === "settled") continue;

        if (job.pendingFailure) {
          try {
            deps.evidence.write(job.pendingFailure);
            delete job.pendingFailure;
            save();
          } catch (error) {
            results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
            continue;
          }
        }

        if (job.state === "stopped") {
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }

        const marker = markerFor(job, rows);
        if (marker) {
          results.push(reconcile(job, marker));
          continue;
        }

        if (job.attempts >= deps.limits.maxAttempts) {
          job.state = "stopped";
          save();
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }

        job.attempts += 1;
        save();
        let record: AttemptEvidence;
        try {
          const response = deps.remote.publish({ key: job.id, intent: job.intent });
          job.remoteId = response.id;
          save();
          record = {
            kind: "attempt", jobId: job.id, attempt: job.attempts,
            outcome: "published", remoteId: response.id,
            response: {
              status: response.status, requestId: response.requestId,
              remaining: response.remaining,
            },
          };
        } catch (error) {
          record = {
            kind: "attempt", jobId: job.id, attempt: job.attempts,
            outcome: "failed", error: errorDetail(error),
          };
          job.pendingFailure = record;
          save();
        }

        try {
          deps.evidence.write(record);
          if (record.outcome === "failed") {
            delete job.pendingFailure;
            save();
            results.push({ jobId: job.id, outcome: "failed", detail: record.error });
          } else {
            job.state = "settled";
            save();
            results.push({ jobId: job.id, outcome: "published" });
          }
        } catch (error) {
          results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
        }
      }
      return { complete: store.jobs.every(job => job.state === "settled"), results };
    },

    jobs() { return store.jobs.map(snapshot); },
    close() { save(); },
  };
}
