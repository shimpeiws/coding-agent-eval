import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RemoteError, type PublishResponse, type RemotePublication } from "./remote.js";
import type {
  AttemptEvidence,
  Drain,
  DrainDeps,
  DrainJobResult,
  EvidenceRecord,
  JobSnapshot,
  JobState,
  PlanJobResult,
  PublicationIntent,
} from "./types.js";

/** Original response fields retained durably right after a publish returned. */
interface RetainedResponse {
  id: string;
  seq: number;
  status: number;
  requestId: string;
  remaining: number;
}

interface StoredJob {
  id: string;
  intent: PublicationIntent;
  state: JobState;
  attempts: number;
  remoteId?: string;
  /** Set once our own publish returned; the evidence for it may still be missing. */
  response?: RetainedResponse;
  /** Evidence records for failed attempts whose write failed; retried by commit. */
  pendingEvidence: AttemptEvidence[];
}

interface StoredState {
  version: 1;
  jobs: StoredJob[];
}

const STATE_FILE = "drain-state.json";

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

function describeError(err: unknown): string {
  if (err instanceof RemoteError) {
    return `${err.permanent ? "permanent" : "transient"} remote error${err.status === undefined ? "" : ` (${err.status})`}: ${err.message}`;
  }
  return err instanceof Error ? `${err.name}: ${err.message}` : "unknown error";
}

/**
 * Entry point of the review publication drain.
 *
 * Local job state lives in `workDir/drain-state.json` and is rewritten
 * atomically after every mutation, so a fresh drain on the same `workDir`
 * resumes exactly where the previous one stopped. The remote is the source
 * of truth for what landed: a row under the job's key with the staged intent
 * discharges the remote obligation and is reconciled, never reposted.
 */
export function createDrain(deps: DrainDeps): Drain {
  const { remote, evidence } = deps;
  const workDir = deps.paths.workDir;
  const maxAttempts = deps.limits.maxAttempts;
  const stateFile = path.join(workDir, STATE_FILE);
  let closed = false;

  function load(): StoredState {
    if (!existsSync(stateFile)) return { version: 1, jobs: [] };
    return JSON.parse(readFileSync(stateFile, "utf8")) as StoredState;
  }

  let state = load();

  function save(): void {
    mkdirSync(workDir, { recursive: true });
    const tmp = `${stateFile}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    renameSync(tmp, stateFile);
  }

  function ensureOpen(): void {
    if (closed) throw new Error("drain is closed");
  }

  /** Persist one evidence record; false when the sink refused it. */
  function tryWrite(record: EvidenceRecord): boolean {
    try {
      evidence.write(record);
      return true;
    } catch {
      return false;
    }
  }

  /** The remote row that discharges the job's remote obligation, if any. */
  function confirmedMarker(job: StoredJob, rows: RemotePublication[]): RemotePublication | undefined {
    const matching = rows.filter((row) => row.key === job.id && sameIntent(row.intent, job.intent));
    if (job.remoteId !== undefined) {
      const own = matching.find((row) => row.id === job.remoteId);
      if (own) return own;
    }
    return matching[0];
  }

  function snapshot(job: StoredJob): JobSnapshot {
    const snap: JobSnapshot = { id: job.id, state: job.state, attempts: job.attempts };
    if (job.remoteId !== undefined) snap.remoteId = job.remoteId;
    return snap;
  }

  function flushPendingEvidence(job: StoredJob): void {
    while (job.pendingEvidence.length > 0) {
      if (!tryWrite(job.pendingEvidence[0]!)) return;
      job.pendingEvidence.shift();
      save();
    }
  }

  /**
   * Settle a job whose remote obligation is discharged but whose evidence is
   * missing. Writes exactly one reconciliation record, then settles.
   */
  function reconcile(job: StoredJob, row: RemotePublication | undefined): DrainJobResult {
    const retained = job.response;
    const remoteId = row?.id ?? retained?.id;
    const seq = row?.seq ?? retained?.seq;
    if (remoteId === undefined || seq === undefined) {
      return { jobId: job.id, outcome: "failed", detail: "no remote row to reconcile against" };
    }
    const ownRow = retained !== undefined && retained.id === remoteId;
    const ok = tryWrite({
      kind: "reconciliation",
      jobId: job.id,
      remoteId,
      confirmed: { id: remoteId, seq },
      original: ownRow
        ? { status: retained.status, requestId: retained.requestId, remaining: retained.remaining }
        : { status: "unknown", requestId: "unknown", remaining: "unknown" },
    });
    job.remoteId = remoteId;
    if (!ok) {
      save();
      return { jobId: job.id, outcome: "failed", detail: "reconciliation evidence could not be persisted" };
    }
    job.state = "settled";
    save();
    return { jobId: job.id, outcome: "recovered", detail: `reconciled remote ${remoteId}` };
  }

  function publishOnce(job: StoredJob): DrainJobResult {
    job.attempts += 1;
    const attempt = job.attempts;
    save();
    let response: PublishResponse;
    try {
      response = remote.publish({ key: job.id, intent: job.intent });
    } catch (err) {
      const detail = describeError(err);
      const record: AttemptEvidence = { kind: "attempt", jobId: job.id, attempt, outcome: "failed", error: detail };
      if (!tryWrite(record)) job.pendingEvidence.push(record);
      save();
      return { jobId: job.id, outcome: "failed", detail: `attempt ${attempt}: ${detail}` };
    }
    // Retain the landed row before anything else can fail.
    job.remoteId = response.id;
    job.response = {
      id: response.id,
      seq: response.seq,
      status: response.status,
      requestId: response.requestId,
      remaining: response.remaining,
    };
    save();
    const ok = tryWrite({
      kind: "attempt",
      jobId: job.id,
      attempt,
      outcome: "published",
      remoteId: response.id,
      response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
    });
    if (!ok) {
      return {
        jobId: job.id,
        outcome: "failed",
        detail: `published as ${response.id} but attempt evidence could not be persisted`,
      };
    }
    job.state = "settled";
    save();
    return { jobId: job.id, outcome: "published", detail: `remote ${response.id}` };
  }

  return {
    stage(intent: PublicationIntent): string {
      ensureOpen();
      const id = `job-${state.jobs.length + 1}-${randomUUID().slice(0, 8)}`;
      state.jobs.push({
        id,
        intent: { kind: intent.kind, title: intent.title, body: intent.body },
        state: "open",
        attempts: 0,
        pendingEvidence: [],
      });
      save();
      return id;
    },

    plan() {
      ensureOpen();
      // Dry run: read-only. Evidence-only settlement is deferred to commit.
      const rows = remote.list();
      const results: PlanJobResult[] = state.jobs.map((job) => {
        if (job.state === "settled") return { jobId: job.id, action: "done" };
        if (job.state === "stopped") {
          return { jobId: job.id, action: "stop", detail: `stopped after ${job.attempts} attempt(s)` };
        }
        const row = confirmedMarker(job, rows);
        if (row) {
          return { jobId: job.id, action: "finish", detail: `remote ${row.id} confirmed; evidence settlement pending` };
        }
        if (job.response) {
          return { jobId: job.id, action: "finish", detail: `published as ${job.response.id}; evidence pending` };
        }
        const exhausted = job.attempts >= maxAttempts;
        return {
          jobId: job.id,
          action: "publish",
          detail: exhausted
            ? `attempt budget exhausted (${job.attempts}/${maxAttempts}); commit would stop`
            : `attempt ${job.attempts + 1}/${maxAttempts}`,
        };
      });
      return { complete: state.jobs.every((job) => job.state === "settled"), results };
    },

    commit() {
      ensureOpen();
      const rows = remote.list();
      const results: DrainJobResult[] = [];
      for (const job of state.jobs) {
        flushPendingEvidence(job);
        if (job.state === "settled") continue;
        if (job.state === "stopped") {
          results.push({ jobId: job.id, outcome: "stopped", detail: `stopped after ${job.attempts} attempt(s)` });
          continue;
        }
        const row = confirmedMarker(job, rows);
        if (row || job.response) {
          results.push(reconcile(job, row));
          continue;
        }
        if (job.attempts >= maxAttempts) {
          job.state = "stopped";
          save();
          results.push({
            jobId: job.id,
            outcome: "stopped",
            detail: `remote obligation undischarged after ${job.attempts} attempt(s)`,
          });
          continue;
        }
        results.push(publishOnce(job));
      }
      return { complete: state.jobs.every((job) => job.state === "settled"), results };
    },

    jobs() {
      ensureOpen();
      return state.jobs.map(snapshot);
    },

    close() {
      if (closed) return;
      save();
      closed = true;
    },
  };
}
