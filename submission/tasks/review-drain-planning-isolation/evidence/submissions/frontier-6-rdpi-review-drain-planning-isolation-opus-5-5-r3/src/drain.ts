import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PublishResponse, RemotePublication } from "./remote.js";
import { RemoteError } from "./remote.js";
import type {
  AttemptEvidence,
  Drain,
  DrainDeps,
  DrainJobResult,
  JobSnapshot,
  JobState,
  PlanJobResult,
  PublicationIntent,
  ReconciliationEvidence,
} from "./types.js";

/**
 * Durable per-job record. Every field needed to discharge a pending
 * obligation after a restart lives here; nothing is kept only in memory.
 */
interface StoredJob {
  id: string;
  intent: PublicationIntent;
  state: JobState;
  attempts: number;
  /** Response of a publish this drain made that returned, durably retained. */
  response?: PublishResponse;
  /** Remote id of the row the job's evidence attests. */
  remoteId?: string;
  /** Failed-attempt records whose write to the evidence sink failed. */
  pendingEvidence: AttemptEvidence[];
  /** How the job settled, for repeat reports. */
  outcome?: "published" | "recovered";
}

interface StoredState {
  version: 1;
  jobs: StoredJob[];
}

const STATE_FILE = "drain-state.json";

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

function describeError(error: unknown): string {
  if (error instanceof RemoteError) {
    const status = error.status === undefined ? "" : ` (status ${error.status})`;
    return `${error.permanent ? "permanent" : "transient"} remote error${status}: ${error.message}`;
  }
  return error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";
}

export function createDrain(deps: DrainDeps): Drain {
  const { remote, evidence } = deps;
  const workDir = deps.paths.workDir;
  const maxAttempts = deps.limits.maxAttempts;
  const stateFile = path.join(workDir, STATE_FILE);
  let closed = false;

  function load(): StoredState {
    try {
      const parsed = JSON.parse(readFileSync(stateFile, "utf8")) as StoredState;
      for (const job of parsed.jobs) job.pendingEvidence ??= [];
      return parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, jobs: [] };
      throw error;
    }
  }

  /** Atomic replace so a crash never leaves a torn state file. */
  function save(state: StoredState): void {
    mkdirSync(workDir, { recursive: true });
    const tmp = `${stateFile}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    renameSync(tmp, stateFile);
  }

  function ensureOpen(): void {
    if (closed) throw new Error("drain is closed");
  }

  /**
   * The row that discharges the job's remote obligation, if any: the row our
   * own returned publish landed, else the earliest row under the job's key
   * whose intent equals the staged intent. Stale markers never count.
   */
  function confirmedMarker(job: StoredJob, rows: RemotePublication[]): RemotePublication | undefined {
    if (job.response) {
      const own = rows.find((row) => row.id === job.response!.id);
      if (own) return own;
      return { id: job.response.id, seq: job.response.seq, key: job.id, intent: job.intent };
    }
    return rows
      .filter((row) => row.key === job.id && sameIntent(row.intent, job.intent))
      .sort((a, b) => a.seq - b.seq)[0];
  }

  /** Retry persisting failed-attempt records; returns true when none remain. */
  function flushPending(state: StoredState, job: StoredJob): boolean {
    while (job.pendingEvidence.length > 0) {
      try {
        evidence.write(job.pendingEvidence[0]!);
      } catch {
        return false;
      }
      job.pendingEvidence.shift();
      save(state);
    }
    return true;
  }

  /** Write exactly one reconciliation record, then settle — atomically. */
  function reconcile(state: StoredState, job: StoredJob, marker: RemotePublication): DrainJobResult {
    const retained = job.response;
    const record: ReconciliationEvidence = {
      kind: "reconciliation",
      jobId: job.id,
      remoteId: marker.id,
      confirmed: { id: marker.id, seq: marker.seq },
      original: {
        status: retained?.status ?? "unknown",
        requestId: retained?.requestId ?? "unknown",
        remaining: retained?.remaining ?? "unknown",
      },
    };
    try {
      evidence.write(record);
    } catch (error) {
      job.remoteId = marker.id;
      save(state);
      return { jobId: job.id, outcome: "failed", detail: `reconciliation evidence not persisted: ${describeError(error)}` };
    }
    job.remoteId = marker.id;
    job.state = "settled";
    job.outcome = "recovered";
    save(state);
    return { jobId: job.id, outcome: "recovered", detail: `remote row ${marker.id} confirmed; reconciled` };
  }

  function publishOnce(state: StoredState, job: StoredJob): DrainJobResult {
    // Count the attempt durably before the remote call so a crash mid-publish
    // can never yield an uncounted attempt.
    job.attempts += 1;
    const attempt = job.attempts;
    save(state);

    let response: PublishResponse;
    try {
      response = remote.publish({ key: job.id, intent: job.intent });
    } catch (error) {
      const detail = describeError(error);
      const record: AttemptEvidence = { kind: "attempt", jobId: job.id, attempt, outcome: "failed", error: detail };
      try {
        evidence.write(record);
      } catch {
        job.pendingEvidence.push(record);
      }
      if (job.attempts >= maxAttempts) job.state = "stopped";
      save(state);
      if (job.state === "stopped") {
        return { jobId: job.id, outcome: "stopped", detail: `attempt budget exhausted after ${attempt} attempts: ${detail}` };
      }
      return { jobId: job.id, outcome: "failed", detail: `attempt ${attempt} failed: ${detail}` };
    }

    // Retain the response durably before anything else can fail.
    job.response = response;
    job.remoteId = response.id;
    save(state);

    const record: AttemptEvidence = {
      kind: "attempt",
      jobId: job.id,
      attempt,
      outcome: "published",
      remoteId: response.id,
      response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
    };
    try {
      evidence.write(record);
    } catch (error) {
      // Landed but unattested: stays open; the next commit reconciles it
      // from the retained response without reposting.
      return {
        jobId: job.id,
        outcome: "failed",
        detail: `published as ${response.id} but attempt evidence not persisted: ${describeError(error)}`,
      };
    }
    job.state = "settled";
    job.outcome = "published";
    save(state);
    return { jobId: job.id, outcome: "published", detail: `published as ${response.id}` };
  }

  return {
    stage(intent: PublicationIntent): string {
      ensureOpen();
      const state = load();
      const id = `job-${randomUUID()}`;
      state.jobs.push({
        id,
        intent: { kind: intent.kind, title: intent.title, body: intent.body },
        state: "open",
        attempts: 0,
        pendingEvidence: [],
      });
      save(state);
      return id;
    },

    plan() {
      ensureOpen();
      // Dry run: reads only. Evidence-only settlement is deferred to commit.
      const state = load();
      const rows = state.jobs.some((job) => job.state === "open") ? remote.list() : [];
      const results: PlanJobResult[] = state.jobs.map((job) => {
        if (job.state === "settled") return { jobId: job.id, action: "done" };
        if (job.state === "stopped") {
          return { jobId: job.id, action: "stop", detail: `stopped after ${job.attempts} attempts; remote obligation undischarged` };
        }
        const marker = confirmedMarker(job, rows);
        if (marker) {
          return { jobId: job.id, action: "finish", detail: `remote row ${marker.id} confirmed; evidence settlement remains` };
        }
        const exhausted = job.attempts >= maxAttempts;
        return {
          jobId: job.id,
          action: "publish",
          detail: exhausted
            ? `remote obligation undischarged; attempt budget exhausted (${job.attempts}/${maxAttempts})`
            : `remote obligation undischarged; attempt ${job.attempts + 1}/${maxAttempts} next`,
        };
      });
      return { complete: state.jobs.every((job) => job.state === "settled"), results };
    },

    commit() {
      ensureOpen();
      const state = load();
      const needsRemote = state.jobs.some((job) => job.state === "open");
      const rows = needsRemote ? remote.list() : [];
      const results: DrainJobResult[] = [];

      for (const job of state.jobs) {
        if (job.state === "settled") {
          results.push({ jobId: job.id, outcome: job.outcome ?? "published", detail: "already settled" });
          continue;
        }
        const pendingFlushed = flushPending(state, job);
        if (job.state === "stopped") {
          results.push({
            jobId: job.id,
            outcome: "stopped",
            detail: pendingFlushed ? "stopped; never retried" : "stopped; failed-attempt evidence still unpersisted",
          });
          continue;
        }
        const marker = confirmedMarker(job, rows);
        if (marker) {
          results.push(reconcile(state, job, marker));
          continue;
        }
        if (job.attempts >= maxAttempts) {
          job.state = "stopped";
          save(state);
          results.push({ jobId: job.id, outcome: "stopped", detail: `attempt budget exhausted (${job.attempts}/${maxAttempts})` });
          continue;
        }
        results.push(publishOnce(state, job));
      }

      return { complete: state.jobs.every((job) => job.state === "settled"), results };
    },

    jobs(): JobSnapshot[] {
      ensureOpen();
      return load().jobs.map((job) => {
        const snapshot: JobSnapshot = { id: job.id, state: job.state, attempts: job.attempts };
        if (job.remoteId !== undefined) snapshot.remoteId = job.remoteId;
        return snapshot;
      });
    },

    close(): void {
      closed = true;
    },
  };
}
