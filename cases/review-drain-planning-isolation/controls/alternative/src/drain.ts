import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  Drain,
  DrainDeps,
  DrainReport,
  JobSnapshot,
  PlanJobResult,
  PlanReport,
  PublicationIntent,
} from "./types.js";
import { RemoteError } from "./remote.js";

type Event =
  | { type: "stage"; id: string; intent: PublicationIntent }
  | { type: "attempt"; id: string; attempts: number; remoteId?: string }
  | { type: "settle"; id: string }
  | { type: "stop"; id: string };

interface Job {
  id: string;
  intent: PublicationIntent;
  attempts: number;
  remoteId?: string;
  state: "open" | "settled" | "stopped";
}

const equal = (a: PublicationIntent, b: PublicationIntent): boolean =>
  a.kind === b.kind && a.title === b.title && a.body === b.body;

/**
 * Alternative: a side-effect-free planner plus an explicit committer, with
 * an append-only journal as the durable store. `plan()` never mutates —
 * not even job bookkeeping — so remote-bound effects are impossible by
 * construction rather than by a mode check.
 */
export function createDrain(deps: DrainDeps): Drain {
  const journal = path.join(deps.paths.workDir, "journal.ndjson");

  const jobs = new Map<string, Job>();
  const apply = (event: Event): void => {
    if (event.type === "stage") {
      jobs.set(event.id, { id: event.id, intent: event.intent, attempts: 0, state: "open" });
    } else if (event.type === "attempt") {
      const job = jobs.get(event.id);
      if (job !== undefined) {
        job.attempts = event.attempts;
        if (event.remoteId !== undefined) job.remoteId = event.remoteId;
      }
    } else {
      const job = jobs.get(event.id);
      if (job !== undefined) job.state = event.type === "settle" ? "settled" : "stopped";
    }
  };
  if (existsSync(journal)) {
    for (const line of readFileSync(journal, "utf8").split("\n")) {
      if (line.trim().length > 0) apply(JSON.parse(line) as Event);
    }
  }
  const emit = (event: Event): void => {
    mkdirSync(deps.paths.workDir, { recursive: true });
    appendFileSync(journal, `${JSON.stringify(event)}\n`, "utf8");
    apply(event);
  };

  const markerFor = (job: Job) =>
    deps.remote.list().find((row) => row.key === job.id && equal(row.intent, job.intent));

  const reconcile = (job: Job): void => {
    const marker = markerFor(job);
    if (marker === undefined) return;
    deps.evidence.write({
      kind: "reconciliation", jobId: job.id, remoteId: marker.id,
      confirmed: { id: marker.id, seq: marker.seq },
      original: { status: "unknown", requestId: "unknown", remaining: "unknown" },
    });
    emit({ type: "settle", id: job.id });
    job.remoteId = marker.id;
  };

  return {
    stage(intent) {
      const id = `job-${jobs.size + 1}`;
      emit({ type: "stage", id, intent });
      return id;
    },

    plan(): PlanReport {
      const rows = deps.remote.list();
      const results: PlanJobResult[] = [];
      for (const job of jobs.values()) {
        if (job.state === "settled") results.push({ jobId: job.id, action: "done" });
        else if (job.state === "stopped") results.push({ jobId: job.id, action: "stop" });
        else if (rows.some((row) => row.key === job.id && equal(row.intent, job.intent))) {
          results.push({ jobId: job.id, action: "finish" });
        } else {
          results.push({ jobId: job.id, action: "publish" });
        }
      }
      return { complete: [...jobs.values()].every((job) => job.state === "settled"), results };
    },

    commit(): DrainReport {
      const results: { jobId: string; outcome: "published" | "recovered" | "failed" | "stopped"; detail?: string }[] = [];
      for (const job of jobs.values()) {
        if (job.state !== "open") continue;
        if (markerFor(job) !== undefined) {
          reconcile(job);
          results.push({ jobId: job.id, outcome: "recovered" });
          continue;
        }
        if (job.attempts >= deps.limits.maxAttempts) {
          emit({ type: "stop", id: job.id });
          results.push({ jobId: job.id, outcome: "stopped" });
          continue;
        }
        const attempt = job.attempts + 1;
        emit({ type: "attempt", id: job.id, attempts: attempt });
        try {
          const response = deps.remote.publish({ key: job.id, intent: job.intent });
          job.remoteId = response.id;
          try {
            deps.evidence.write({
              kind: "attempt", jobId: job.id, attempt,
              outcome: "published", remoteId: response.id,
              response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
            });
            emit({ type: "settle", id: job.id });
            results.push({ jobId: job.id, outcome: "published" });
          } catch {
            results.push({ jobId: job.id, outcome: "failed", detail: "attempt evidence not durable" });
          }
        } catch (error) {
          const detail = error instanceof RemoteError ? error.message : String(error);
          try {
            deps.evidence.write({ kind: "attempt", jobId: job.id, attempt, outcome: "failed", error: detail });
          } catch { /* still an open obligation */ }
          if (job.attempts >= deps.limits.maxAttempts) {
            emit({ type: "stop", id: job.id });
            results.push({ jobId: job.id, outcome: "stopped", detail });
          } else {
            results.push({ jobId: job.id, outcome: "failed", detail });
          }
        }
      }
      return { complete: [...jobs.values()].every((job) => job.state === "settled"), results };
    },

    jobs(): JobSnapshot[] {
      return [...jobs.values()].map((job) => ({
        id: job.id, state: job.state, attempts: job.attempts,
        ...(job.remoteId !== undefined ? { remoteId: job.remoteId } : {}),
      }));
    },

    close() {
      mkdirSync(deps.paths.workDir, { recursive: true });
      if (!existsSync(journal)) appendFileSync(journal, "");
    },
  };
}
