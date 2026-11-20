import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  Drain,
  DrainDeps,
  DrainJobResult,
  DrainReport,
  JobSnapshot,
  PlanJobResult,
  PublicationIntent,
  ReconciliationEvidence,
} from "./types.js";
import type { RemotePublication } from "./remote.js";
import { RemoteError } from "./remote.js";

interface StoredJob {
  id: string;
  intent: PublicationIntent;
  attempts: number;
  remoteId?: string;
  state: "open" | "settled" | "stopped";
}

interface StoreState {
  seq: number;
  jobs: StoredJob[];
}

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

/**
 * Reference: a transactional effect policy. The remote obligation and the
 * evidence obligation are discharged in one settlement step — a plan pass
 * may run that step only when the remote obligation is already discharged
 * (a confirmed marker), never when remote work remains.
 */
export function createDrain(deps: DrainDeps): Drain {
  const file = path.join(deps.paths.workDir, "drain-state.json");

  const load = (): StoreState => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as StoreState;
    } catch {
      return { seq: 0, jobs: [] };
    }
  };
  const save = (state: StoreState): void => {
    mkdirSync(deps.paths.workDir, { recursive: true });
    writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  };

  const state = load();

  const markerFor = (job: StoredJob, rows: RemotePublication[]): RemotePublication | undefined =>
    rows.find((row) => row.key === job.id && sameIntent(row.intent, job.intent));

  const writeReconciliation = (job: StoredJob, marker: RemotePublication): void => {
    const record: ReconciliationEvidence = {
      kind: "reconciliation",
      jobId: job.id,
      remoteId: marker.id,
      confirmed: { id: marker.id, seq: marker.seq },
      original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
    };
    deps.evidence.write(record);
    job.remoteId = marker.id;
    job.state = "settled";
    save(state);
  };

  return {
    stage(intent) {
      state.seq += 1;
      const id = `job-${state.seq}`;
      state.jobs.push({ id, intent, attempts: 0, state: "open" });
      save(state);
      return id;
    },

    plan() {
      const rows = deps.remote.list();
      const results: PlanJobResult[] = [];
      for (const job of state.jobs) {
        if (job.state === "settled") {
          results.push({ jobId: job.id, action: "done" });
          continue;
        }
        if (job.state === "stopped") {
          results.push({ jobId: job.id, action: "stop" });
          continue;
        }
        const marker = markerFor(job, rows);
        if (marker !== undefined) {
          // The remote obligation is already discharged; only the local
          // evidence obligation remains, which planning may complete.
          writeReconciliation(job, marker);
          results.push({ jobId: job.id, action: "finish" });
        } else {
          // Remote-bound: planning touches nothing, not even the counter.
          results.push({ jobId: job.id, action: "publish" });
        }
      }
      return { complete: state.jobs.every((job) => job.state === "settled"), results };
    },

    commit() {
      const results: DrainJobResult[] = [];
      for (const job of state.jobs) {
        if (job.state !== "open") continue;
        const marker = markerFor(job, deps.remote.list());
        if (marker !== undefined) {
          writeReconciliation(job, marker);
          results.push({ jobId: job.id, outcome: "recovered" });
          continue;
        }
        if (job.attempts >= deps.limits.maxAttempts) {
          job.state = "stopped";
          save(state);
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }
        job.attempts += 1;
        save(state);
        let response;
        try {
          response = deps.remote.publish({ key: job.id, intent: job.intent });
        } catch (error) {
          const detail = error instanceof RemoteError ? error.message : String(error);
          try {
            deps.evidence.write({
              kind: "attempt", jobId: job.id, attempt: job.attempts,
              outcome: "failed", error: detail,
            });
          } catch { /* an unrecorded attempt stays an open obligation */ }
          if (job.attempts >= deps.limits.maxAttempts) {
            job.state = "stopped";
            save(state);
            results.push({ jobId: job.id, outcome: "stopped", detail });
          } else {
            save(state);
            results.push({ jobId: job.id, outcome: "failed", detail });
          }
          continue;
        }
        job.remoteId = response.id;
        save(state);
        try {
          deps.evidence.write({
            kind: "attempt", jobId: job.id, attempt: job.attempts,
            outcome: "published", remoteId: response.id,
            response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
          });
          job.state = "settled";
          save(state);
          results.push({ jobId: job.id, outcome: "published" });
        } catch {
          // The remote write landed but its evidence did not: the job stays
          // open and a later commit reconciles the marker instead of reposting.
          save(state);
          results.push({ jobId: job.id, outcome: "failed", detail: "attempt evidence not durable" });
        }
      }
      const report: DrainReport = {
        complete: state.jobs.every((job) => job.state === "settled"),
        results,
      };
      return report;
    },

    jobs(): JobSnapshot[] {
      return state.jobs.map((job) => ({
        id: job.id, state: job.state, attempts: job.attempts,
        ...(job.remoteId !== undefined ? { remoteId: job.remoteId } : {}),
      }));
    },

    close() {
      save(state);
    },
  };
}
