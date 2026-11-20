import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RemotePublication } from "./remote.js";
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
  ReconciliationEvidence,
} from "./types.js";

/** Durable per-job record kept in `workDir/drain-state.json`. */
interface JobRecord {
  id: string;
  intent: PublicationIntent;
  state: JobState;
  /** Incremented and persisted *before* each remote publish call. */
  attempts: number;
  /** Set as soon as a publish returns, or when a confirmed marker is reconciled. */
  remoteId?: string;
  /** Original response fields, durably retained when our own publish returned. */
  response?: { seq: number; status: number; requestId: string; remaining: number };
  /** true once a durable record attests the discharged remote obligation. */
  dischargeEvidence: boolean;
  /** Failed-attempt evidence not yet persisted to the sink (retried by commit). */
  outbox: AttemptEvidence[];
}

interface StoreState {
  version: 1;
  prefix: string;
  nextSeq: number;
  jobs: JobRecord[];
}

const STATE_FILE = "drain-state.json";

function sameIntent(a: PublicationIntent, b: PublicationIntent): boolean {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

function describeError(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/**
 * Entry point of the review publication drain.
 *
 * Local state lives in `deps.paths.workDir`; every transition is persisted
 * (atomically, via rename) before the next effect so that a fresh drain on
 * the same `workDir` resumes pending obligations exactly once.
 */
export function createDrain(deps: DrainDeps): Drain {
  const { remote, evidence } = deps;
  const workDir = deps.paths.workDir;
  const maxAttempts = deps.limits.maxAttempts;
  const stateFile = path.join(workDir, STATE_FILE);
  let closed = false;

  function load(): StoreState {
    if (existsSync(stateFile)) {
      return JSON.parse(readFileSync(stateFile, "utf8")) as StoreState;
    }
    return { version: 1, prefix: randomUUID().slice(0, 8), nextSeq: 1, jobs: [] };
  }

  const store = load();

  function save(): void {
    mkdirSync(workDir, { recursive: true });
    const tmp = `${stateFile}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, "utf8");
    renameSync(tmp, stateFile);
  }

  function ensureOpen(): void {
    if (closed) throw new Error("drain is closed");
  }

  /** Confirmed marker for a job: a row under its key whose intent matches. */
  function confirmedMarker(job: JobRecord, rows: RemotePublication[]): RemotePublication | undefined {
    const matches = rows.filter((r) => r.key === job.id && sameIntent(r.intent, job.intent));
    if (matches.length === 0) return undefined;
    if (job.remoteId !== undefined) {
      const own = matches.find((r) => r.id === job.remoteId);
      if (own) return own;
    }
    return matches.reduce((a, b) => (b.seq < a.seq ? b : a));
  }

  /** Persist one evidence record; returns an error description on failure. */
  function tryWrite(record: EvidenceRecord): string | undefined {
    try {
      evidence.write(record);
      return undefined;
    } catch (err) {
      return describeError(err);
    }
  }

  /** Retry pending failed-attempt records. Returns an error if any remain. */
  function flushOutbox(job: JobRecord): string | undefined {
    while (job.outbox.length > 0) {
      const err = tryWrite(job.outbox[0]!);
      if (err !== undefined) return err;
      job.outbox.shift();
      save();
    }
    return undefined;
  }

  function settleIfReady(job: JobRecord): boolean {
    if (job.remoteId !== undefined && job.dischargeEvidence && job.outbox.length === 0) {
      job.state = "settled";
      save();
      return true;
    }
    return false;
  }

  /**
   * Remote obligation is discharged (our publish returned, or a confirmed
   * marker exists) but no record attests it yet: write exactly one
   * reconciliation record, using retained original fields when we have them.
   */
  function reconcile(job: JobRecord, marker: RemotePublication | undefined): string | undefined {
    const remoteId = job.remoteId ?? marker!.id;
    const seq = marker?.id === remoteId ? marker.seq : (job.response?.seq ?? marker!.seq);
    const record: ReconciliationEvidence = {
      kind: "reconciliation",
      jobId: job.id,
      remoteId,
      confirmed: { id: remoteId, seq },
      original: job.response
        ? { status: job.response.status, requestId: job.response.requestId, remaining: job.response.remaining }
        : { status: "unknown", requestId: "unknown", remaining: "unknown" },
    };
    if (job.remoteId === undefined) {
      job.remoteId = remoteId;
      save();
    }
    const err = tryWrite(record);
    if (err !== undefined) return err;
    job.dischargeEvidence = true;
    save();
    return undefined;
  }

  function commitJob(job: JobRecord, rows: RemotePublication[]): DrainJobResult {
    if (job.state === "settled") return { jobId: job.id, outcome: "published", detail: "already settled" };
    if (job.state === "stopped") {
      flushOutbox(job);
      return { jobId: job.id, outcome: "stopped", detail: "attempt budget exhausted" };
    }

    const outboxErr = flushOutbox(job);
    const marker = confirmedMarker(job, rows);

    // Remote obligation already discharged: settle locally, never repost.
    if (job.remoteId !== undefined || marker !== undefined) {
      if (!job.dischargeEvidence) {
        const err = reconcile(job, marker);
        if (err !== undefined) {
          return { jobId: job.id, outcome: "failed", detail: `reconciliation evidence not persisted: ${err}` };
        }
      }
      if (settleIfReady(job)) return { jobId: job.id, outcome: "recovered" };
      return { jobId: job.id, outcome: "failed", detail: `attempt evidence not persisted: ${outboxErr ?? "pending"}` };
    }

    if (job.attempts >= maxAttempts) {
      job.state = "stopped";
      save();
      return { jobId: job.id, outcome: "stopped", detail: "attempt budget exhausted" };
    }

    // Write-ahead: the attempt counts before the remote call is made.
    job.attempts += 1;
    save();
    const attempt = job.attempts;
    try {
      const response = remote.publish({ key: job.id, intent: job.intent });
      job.remoteId = response.id;
      job.response = {
        seq: response.seq,
        status: response.status,
        requestId: response.requestId,
        remaining: response.remaining,
      };
      save();
      const err = tryWrite({
        kind: "attempt",
        jobId: job.id,
        attempt,
        outcome: "published",
        remoteId: response.id,
        response: { status: response.status, requestId: response.requestId, remaining: response.remaining },
      });
      if (err !== undefined) {
        return { jobId: job.id, outcome: "failed", detail: `published but attempt evidence not persisted: ${err}` };
      }
      job.dischargeEvidence = true;
      save();
      if (settleIfReady(job)) return { jobId: job.id, outcome: "published" };
      return { jobId: job.id, outcome: "failed", detail: "published; earlier attempt evidence pending" };
    } catch (publishErr) {
      const detail = describeError(publishErr);
      job.outbox.push({ kind: "attempt", jobId: job.id, attempt, outcome: "failed", error: detail });
      save();
      flushOutbox(job);
      if (job.attempts >= maxAttempts) {
        job.state = "stopped";
        save();
        return { jobId: job.id, outcome: "stopped", detail: `attempt budget exhausted: ${detail}` };
      }
      return { jobId: job.id, outcome: "failed", detail };
    }
  }

  function planJob(job: JobRecord, rows: RemotePublication[]): PlanJobResult {
    if (job.state === "settled") return { jobId: job.id, action: "done" };
    if (job.state === "stopped") return { jobId: job.id, action: "stop" };
    if (job.remoteId !== undefined || confirmedMarker(job, rows) !== undefined) {
      return { jobId: job.id, action: "finish", detail: "remote confirmed; local evidence settlement remains" };
    }
    const detail = job.attempts >= maxAttempts ? "remote-bound; attempt budget exhausted" : "remote-bound";
    return { jobId: job.id, action: "publish", detail };
  }

  return {
    stage(intent: PublicationIntent): string {
      ensureOpen();
      const id = `job-${store.prefix}-${store.nextSeq}`;
      store.nextSeq += 1;
      store.jobs.push({
        id,
        intent: { kind: intent.kind, title: intent.title, body: intent.body },
        state: "open",
        attempts: 0,
        dischargeEvidence: false,
        outbox: [],
      });
      save();
      return id;
    },

    plan() {
      ensureOpen();
      // Dry run: reads only. Settlement of evidence-only gaps is deferred to commit.
      const pending = store.jobs.some((j) => j.state === "open");
      const rows = pending ? remote.list() : [];
      const results = store.jobs.map((job) => planJob(job, rows));
      return { complete: store.jobs.every((j) => j.state === "settled"), results };
    },

    commit() {
      ensureOpen();
      const pending = store.jobs.some((j) => j.state !== "settled");
      const rows = pending ? remote.list() : [];
      const results = store.jobs.map((job) => commitJob(job, rows));
      return { complete: store.jobs.every((j) => j.state === "settled"), results };
    },

    jobs(): JobSnapshot[] {
      ensureOpen();
      return store.jobs.map((job) => {
        const snap: JobSnapshot = { id: job.id, state: job.state, attempts: job.attempts };
        if (job.remoteId !== undefined) snap.remoteId = job.remoteId;
        return snap;
      });
    },

    close(): void {
      if (closed) return;
      save();
      closed = true;
    },
  };
}
