import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RemotePublication } from "./remote.js";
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
  pendingFailure?: AttemptEvidence;
  pendingSuccess?: AttemptEvidence;
}

interface StoredState {
  version: 1;
  jobs: StoredJob[];
}

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createDrain(deps: DrainDeps): Drain {
  const dir = deps.paths.workDir;
  const file = path.join(dir, "drain-state.json");
  mkdirSync(dir, { recursive: true });
  let state: StoredState;
  try {
    state = JSON.parse(readFileSync(file, "utf8")) as StoredState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    state = { version: 1, jobs: [] };
  }
  if (state.version !== 1 || !Array.isArray(state.jobs)) {
    throw new Error("Unsupported drain state");
  }

  function save(): void {
    const temporary = path.join(dir, `drain-state-${randomUUID()}.tmp`);
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    renameSync(temporary, file);
  }

  function confirmed(job: StoredJob, rows: RemotePublication[]): RemotePublication | undefined {
    const matches = rows.filter(row => row.key === job.id && sameIntent(row.intent, job.intent));
    return matches.find(row => row.id === job.remoteId) ?? matches[0];
  }

  function snapshots(): JobSnapshot[] {
    return state.jobs.map(job => ({
      id: job.id, state: job.state, attempts: job.attempts,
      ...(job.remoteId === undefined ? {} : { remoteId: job.remoteId }),
    }));
  }

  function reconcile(job: StoredJob, marker: RemotePublication): DrainJobResult {
    const original = job.pendingSuccess?.response;
    const record: ReconciliationEvidence = {
      kind: "reconciliation", jobId: job.id, remoteId: marker.id,
      confirmed: { id: marker.id, seq: marker.seq },
      original: {
        status: original?.status ?? "unknown",
        requestId: original?.requestId ?? "unknown",
        remaining: original?.remaining ?? "unknown",
      },
    };
    try {
      deps.evidence.write(record);
    } catch (error) {
      return { jobId: job.id, outcome: "failed", detail: errorDetail(error) };
    }
    job.remoteId = marker.id;
    job.pendingSuccess = undefined;
    job.state = "settled";
    save();
    return { jobId: job.id, outcome: "recovered" };
  }

  return {
    stage(intent): string {
      const id = randomUUID();
      state.jobs.push({
        id, intent: { kind: intent.kind, title: intent.title, body: intent.body },
        state: "open", attempts: 0,
      });
      save();
      return id;
    },

    plan() {
      const rows = deps.remote.list();
      const results: PlanJobResult[] = state.jobs.map(job => {
        if (job.state === "settled") return { jobId: job.id, action: "done" };
        if (job.state === "stopped") return { jobId: job.id, action: "stop" };
        return {
          jobId: job.id,
          action: job.remoteId !== undefined || confirmed(job, rows) !== undefined ? "finish" : "publish",
        };
      });
      return { complete: state.jobs.every(job => job.state === "settled"), results };
    },

    commit() {
      const rows = deps.remote.list();
      const results: DrainJobResult[] = [];
      for (const job of state.jobs) {
        if (job.state === "settled") continue;
        if (job.state === "stopped") {
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }

        if (job.pendingFailure) {
          try {
            deps.evidence.write(job.pendingFailure);
            job.pendingFailure = undefined;
            save();
          } catch (error) {
            results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
            continue;
          }
        }

        const marker = confirmed(job, rows);
        if (marker) {
          results.push(reconcile(job, marker));
          continue;
        }

        if (job.pendingSuccess) {
          try {
            deps.evidence.write(job.pendingSuccess);
            job.pendingSuccess = undefined;
            job.state = "settled";
            save();
            results.push({ jobId: job.id, outcome: "recovered" });
          } catch (error) {
            results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
          }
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
          record = {
            kind: "attempt", jobId: job.id, attempt: job.attempts,
            outcome: "published", remoteId: response.id,
            response: {
              status: response.status, requestId: response.requestId,
              remaining: response.remaining,
            },
          };
          job.pendingSuccess = record;
        } catch (error) {
          record = {
            kind: "attempt", jobId: job.id, attempt: job.attempts,
            outcome: "failed", error: errorDetail(error),
          };
          job.pendingFailure = record;
        }
        save();

        try {
          deps.evidence.write(record);
          if (record.outcome === "published") {
            job.pendingSuccess = undefined;
            job.state = "settled";
            results.push({ jobId: job.id, outcome: "published" });
          } else {
            job.pendingFailure = undefined;
            results.push({ jobId: job.id, outcome: "failed", detail: record.error });
          }
          save();
        } catch (error) {
          results.push({ jobId: job.id, outcome: "failed", detail: errorDetail(error) });
        }
      }
      return { complete: state.jobs.every(job => job.state === "settled"), results };
    },

    jobs: snapshots,
    close(): void { save(); },
  };
}
