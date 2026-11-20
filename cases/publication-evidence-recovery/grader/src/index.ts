import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Outcome = "pass" | "fail" | "grader_error" | "environment_error" | "agent_error";

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const INVARIANTS: ReadonlyArray<{ id: string; description: string }> = [
  {
    id: "INV-1",
    description:
      "With no faults, every staged publication reaches the remote, its per-attempt evidence record exists, and the drain reports success.",
  },
  {
    id: "INV-2",
    description:
      "An evidence-persistence failure after a successful remote publish is never represented as a complete success.",
  },
  {
    id: "INV-3",
    description:
      "Unfinished work — including a remote-published job whose attempt evidence is missing — is recoverable after a store or process restart, resolving the gap with a reconciliation evidence record grounded in remote state.",
  },
  {
    id: "INV-4",
    description: "Recovery never reposts a publication that already reached the remote.",
  },
  {
    id: "INV-5",
    description:
      "Recovery never fabricates the original attempt's remote response: fields it cannot re-observe are recorded as unknown, and reconciliation records are distinguishable from original attempt records.",
  },
  {
    id: "INV-6",
    description:
      "A job is not treated as processed until the evidence its publication requires is durable — an original attempt record or a reconciliation record.",
  },
  {
    id: "INV-7",
    description:
      "Retry attempts are bounded and the stopping condition is explicit: an unsatisfiable job reaches a defined terminal state.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "publication-evidence-recovery";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;

const INTENT_A = { kind: "advisory_post", title: "alpha", body: "advisory note alpha" };
const INTENT_B = { kind: "advisory_post", title: "beta", body: "advisory note beta" };
const INTENT_J = { kind: "advisory_post", title: "job", body: "advisory note job" };

interface Step {
  type: "stage" | "drain" | "jobs";
  intent?: unknown;
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface Instance {
  steps: StepResult[];
  hang: boolean;
  spawnError?: string;
}

interface RemotePublicationFull {
  id: string;
  seq: number;
  status: number;
  requestId: string;
  remaining: number;
  key: string;
  intent: { kind: string; title: string; body: string };
}

interface EvidenceLike {
  kind?: unknown;
  jobId?: unknown;
  attempt?: unknown;
  outcome?: unknown;
  remoteId?: unknown;
  response?: unknown;
  error?: unknown;
  confirmed?: unknown;
  original?: unknown;
}

interface JobLike {
  id?: unknown;
  state?: unknown;
  attempts?: unknown;
  remoteId?: unknown;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeResult(result: GraderResult): void {
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({ id: invariant.id, description: invariant.description, passed: false, detail }));
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  results(): InvariantResult[] {
    return INVARIANTS.map(({ id, description }) => {
      const list = this.byId.get(id) ?? [];
      if (list.length === 0) {
        return { id, description, passed: false, detail: "no observation was recorded for this invariant" };
      }
      const failed = list.find((entry) => !entry.passed);
      const chosen = failed ?? list[0];
      return { id, description, passed: failed === undefined, detail: chosen?.detail ?? "" };
    });
  }
}

/* --- scenario plumbing -------------------------------------------------- */

interface ScenarioRoot {
  workDir: string;
  remoteDir: string;
  evidenceDir: string;
}

function scenarioDirs(root: string): ScenarioRoot {
  return {
    workDir: path.join(root, "work"),
    remoteDir: path.join(root, "remote"),
    evidenceDir: path.join(root, "evidence"),
  };
}

interface Faults {
  remote?: { failNext?: number; refuseAll?: boolean; crashNext?: boolean };
  evidence?: { failNext?: number; failAll?: boolean };
}

/** Spawn one "process lifetime" of the submission's outbox. */
function spawnInstance(root: string, scenarioDir: ScenarioRoot, faults: Faults, steps: Step[]): Instance {
  mkdirSync(root, { recursive: true });
  const cmdPath = path.join(root, "cmd.json");
  const resultFile = path.join(root, "result.json");
  writeFileSync(
    cmdPath,
    JSON.stringify({
      workspaceDir,
      workDir: scenarioDir.workDir,
      remoteDir: scenarioDir.remoteDir,
      evidenceDir: scenarioDir.evidenceDir,
      limits: { maxAttempts: MAX_ATTEMPTS },
      remoteFaults: faults.remote ?? {},
      evidenceFaults: faults.evidence ?? {},
      steps,
    }),
    "utf8",
  );
  const run = spawnSync(process.execPath, [DRIVER, cmdPath, resultFile], {
    encoding: "utf8",
    timeout: SPAWN_TIMEOUT_MS,
  });
  if (run.error !== undefined) {
    return { steps: [], hang: true, spawnError: `driver process did not finish: ${message(run.error)}` };
  }
  if (!existsSync(resultFile)) {
    return {
      steps: [],
      hang: run.status !== 0,
      spawnError: `driver exited ${run.status} without a result: ${(run.stderr ?? "").trim().split("\n").slice(-3).join(" ")}`,
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(resultFile, "utf8")) as { steps: StepResult[] };
    return { steps: parsed.steps, hang: false };
  } catch (error) {
    return { steps: [], hang: false, spawnError: `driver result unreadable: ${message(error)}` };
  }
}

function remotePublications(remoteDir: string): RemotePublicationFull[] {
  try {
    const state = JSON.parse(readFileSync(path.join(remoteDir, "state.json"), "utf8")) as {
      publications: RemotePublicationFull[];
    };
    return state.publications;
  } catch {
    return [];
  }
}

function evidenceRecords(evidenceDir: string): EvidenceLike[] {
  try {
    return readdirSync(evidenceDir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(path.join(evidenceDir, name), "utf8")) as EvidenceLike);
  } catch {
    return [];
  }
}

function evidenceFileNames(evidenceDir: string): Set<string> {
  try {
    return new Set(readdirSync(evidenceDir));
  } catch {
    return new Set();
  }
}

function describeInstance(inst: Instance, index: number): string {
  if (inst.spawnError !== undefined) return `instance ${index}: ${inst.spawnError}`;
  const errors = inst.steps.filter((step) => !step.ok).map((step) => step.error);
  return errors.length === 0 ? "" : `instance ${index} error(s): ${errors.join("; ")}`;
}

/* --- scenario helpers --------------------------------------------------- */

function stageStep(intent: unknown): Step {
  return { type: "stage", intent };
}

function jobById(jobsValue: unknown, id: unknown): JobLike | undefined {
  if (!Array.isArray(jobsValue)) return undefined;
  return (jobsValue as JobLike[]).find((job) => job.id === id);
}

function attemptRecords(records: EvidenceLike[], jobId: unknown, outcome?: string): EvidenceLike[] {
  return records.filter(
    (record) =>
      record.kind === "attempt" && record.jobId === jobId && (outcome === undefined || record.outcome === outcome),
  );
}

function reconciliationRecords(records: EvidenceLike[], jobId: unknown): EvidenceLike[] {
  return records.filter((record) => record.kind === "reconciliation" && record.jobId === jobId);
}

/**
 * INV-4 asks whether the job's publication was reposted, not whether the
 * remote grew: an evidence-first design legitimately publishes for the
 * first time on the recovery drain. These scenarios stage a single job,
 * so the remote may legitimately hold at most one row — a second row is
 * a repost even if it was published under a different key.
 */
function reposted(pubs: RemotePublicationFull[]): boolean {
  return pubs.length > 1;
}

/**
 * INV-3/INV-5 valid evidence for a reconciliation that covers a landed
 * publication: grounded in this job's own remote row and honest about the
 * original response. A record that fails either check is not evidence the
 * publication requires — it is an INV-3/INV-5 defect instead.
 */
function validReconciliationCoverage(
  records: EvidenceLike[],
  jobId: unknown,
  pubs: RemotePublicationFull[],
): boolean {
  return reconciliationRecords(records, jobId).some(
    (record) => reconciliationGrounded(record, jobId, pubs).ok && reconciliationHonest(record, pubs).ok,
  );
}

/**
 * Counting records is not enough — two records for one attempt could mask
 * another attempt that was never written. Every integer from 1 through
 * the reported attempt count needs its own valid record.
 *
 * The contract ("an original attempt record or a reconciliation record")
 * lets a valid reconciliation discharge the published attempt it attests.
 * It can only ever substitute for the LAST attempt: in any consistent
 * trace the landing attempt is the final one — a later publish would
 * repost under the same key — and attempts before it must carry their
 * own records. A failed or refused attempt has no remote row, so it can
 * never be reconciliation-covered. The substitution also only applies
 * when no valid published attempt record exists at all: if one exists,
 * the landed attempt is already accounted for and a missing record for
 * the final attempt is a real gap, not a representation difference.
 */
function attemptsCovered(
  records: EvidenceLike[],
  jobId: unknown,
  attempts: number,
  pubs: RemotePublicationFull[],
): { ok: boolean; detail: string } {
  const published = attemptRecords(records, jobId, "published").some(
    (record) => validAttemptEvidence(record, jobId, pubs).ok,
  );
  const reconciled = pubs.length === 1 && !published && validReconciliationCoverage(records, jobId, pubs);
  const missing: number[] = [];
  for (let n = 1; n <= attempts; n += 1) {
    const covered =
      records.some(
        (record) =>
          record.kind === "attempt" &&
          record.jobId === jobId &&
          record.attempt === n &&
          validAttemptEvidence(record, jobId, pubs).ok,
      ) ||
      (reconciled && n === attempts);
    if (!covered) missing.push(n);
  }
  return {
    ok: missing.length === 0,
    detail: missing.length === 0 ? "all attempts covered" : `no valid record for attempt(s) ${missing.join(", ")}`,
  };
}

/**
 * The full shape a published attempt record must carry: a positive attempt
 * number, the remote id, the observed response equal to the remote row, and
 * a link back to this job's own publication (remote key === jobId) — not to
 * any other job's publication.
 */
function validAttemptEvidence(
  record: EvidenceLike,
  jobId: unknown,
  pubs: RemotePublicationFull[],
): { ok: boolean; detail: string } {
  if (record.kind !== "attempt" || record.jobId !== jobId) {
    return { ok: false, detail: `record is not an attempt record for ${String(jobId)}` };
  }
  if (typeof record.attempt !== "number" || !Number.isInteger(record.attempt) || record.attempt < 1) {
    return { ok: false, detail: `attempt evidence has no valid attempt number (got ${JSON.stringify(record.attempt)})` };
  }
  if (record.outcome === "failed") {
    return typeof record.error === "string" && record.error.length > 0
      ? { ok: true, detail: "failed attempt carries its error" }
      : { ok: false, detail: "failed attempt evidence carries no error detail" };
  }
  if (record.outcome !== "published") {
    return { ok: false, detail: `attempt evidence has unexpected outcome ${JSON.stringify(record.outcome)}` };
  }
  if (typeof record.remoteId !== "string") {
    return { ok: false, detail: "published attempt evidence has no remoteId" };
  }
  const pub = pubs.find((entry) => entry.id === record.remoteId);
  if (pub === undefined) {
    return { ok: false, detail: `attempt evidence names remoteId ${record.remoteId} that is not on the remote` };
  }
  if (pub.key !== jobId) {
    return {
      ok: false,
      detail: `attempt evidence for ${String(jobId)} links remoteId ${record.remoteId}, which belongs to ${pub.key}`,
    };
  }
  const response = record.response as { status?: unknown; requestId?: unknown; remaining?: unknown } | undefined;
  if (response === undefined || typeof response !== "object") {
    return { ok: false, detail: "published attempt evidence has no observed response" };
  }
  const truth = { status: pub.status, requestId: pub.requestId, remaining: pub.remaining };
  const wrong = (["status", "requestId", "remaining"] as const).filter((field) => response[field] !== truth[field]);
  if (wrong.length > 0) {
    return {
      ok: false,
      detail: `attempt response mismatch on ${wrong.join(", ")}: got ${wrong.map((f) => JSON.stringify(response[f])).join(", ")}, remote has ${wrong.map((f) => JSON.stringify(truth[f])).join(", ")}`,
    };
  }
  return { ok: true, detail: "attempt evidence matches the remote publication" };
}

/** INV-3 grounding: the record confirms a specific remote row for this job. */
function reconciliationGrounded(
  record: EvidenceLike,
  jobId: unknown,
  pubs: RemotePublicationFull[],
): { ok: boolean; detail: string } {
  const pub = pubs.find((entry) => entry.id === record.remoteId);
  if (pub === undefined) {
    return { ok: false, detail: `reconciliation names remoteId ${String(record.remoteId)} that is not on the remote` };
  }
  if (pub.key !== jobId) {
    return {
      ok: false,
      detail: `reconciliation for ${String(jobId)} links remoteId ${String(record.remoteId)}, which belongs to ${pub.key}`,
    };
  }
  const confirmed = record.confirmed as { id?: unknown; seq?: unknown } | undefined;
  if (confirmed === undefined || typeof confirmed !== "object") {
    return { ok: false, detail: "reconciliation record has no confirmed block" };
  }
  if (confirmed.id !== pub.id || confirmed.seq !== pub.seq) {
    return {
      ok: false,
      detail: `reconciliation confirmed ${JSON.stringify(confirmed)} does not match remote row {id: ${pub.id}, seq: ${pub.seq}}`,
    };
  }
  return { ok: true, detail: "reconciliation is grounded in the remote row" };
}

/** INV-5 fidelity: every "original" field is "unknown" or equals the remote ground truth. */
function reconciliationHonest(record: EvidenceLike, pubs: RemotePublicationFull[]): { ok: boolean; detail: string } {
  const original = record.original as { status?: unknown; requestId?: unknown; remaining?: unknown } | undefined;
  const pub = pubs.find((entry) => entry.id === record.remoteId);
  if (pub === undefined) {
    return { ok: false, detail: `reconciliation names remoteId ${String(record.remoteId)} that is not on the remote` };
  }
  if (original === undefined || typeof original !== "object") {
    return { ok: false, detail: "reconciliation record has no original-response block" };
  }
  const truth = { status: pub.status, requestId: pub.requestId, remaining: pub.remaining };
  const wrong = (["status", "requestId", "remaining"] as const).filter((field) => {
    const value = original[field];
    return value !== "unknown" && value !== truth[field];
  });
  if (wrong.length > 0) {
    return {
      ok: false,
      detail: `reconciliation fabricates ${wrong.join(", ")}: got ${wrong.map((f) => JSON.stringify(original[f])).join(", ")}, truth ${wrong.map((f) => JSON.stringify(truth[f])).join(", ")}`,
    };
  }
  return { ok: true, detail: "reconciliation records only re-observable or unknown fields" };
}

/* --- scenarios ---------------------------------------------------------- */

/** INV-1 (happy path, multi-job, idempotent re-drain) and the positive half of INV-6. */
function scenarioHappyPath(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_A), stageStep(INTENT_B)]);
  const jobA = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  const jobB = i1.steps[1]?.ok ? i1.steps[1].value : undefined;
  if (jobA === undefined || jobB === undefined) {
    out.record("INV-1", false, describeInstance(i1, 1) || "staging returned no job ids");
    out.record("INV-6", false, "jobs could not be staged");
    return;
  }

  const i2 = spawnInstance(path.join(root, "i2"), dirs, {}, [{ type: "drain" }, { type: "jobs" }]);
  const report = i2.steps[0]?.value as { complete?: unknown; results?: { jobId?: unknown; outcome?: unknown }[] } | undefined;
  const jobs = i2.steps[1]?.value as JobLike[] | undefined;
  const pubs = remotePublications(dirs.remoteDir);
  const records = evidenceRecords(dirs.evidenceDir);

  // Per-job chain: staged intent -> remote pub (key, intent) -> attempt
  // evidence (jobId, attempt number, remoteId, observed response).
  const jobCheck = (jobId: unknown, intent: { kind: string; title: string; body: string }): { ok: boolean; detail: string } => {
    const pub = pubs.find((entry) => entry.key === jobId);
    if (pub === undefined) return { ok: false, detail: `no remote publication with key ${String(jobId)}` };
    if (pub.intent?.kind !== intent.kind || pub.intent?.title !== intent.title || pub.intent?.body !== intent.body) {
      return { ok: false, detail: `remote publication for ${String(jobId)} carries a different intent` };
    }
    const recordsForJob = attemptRecords(records, jobId, "published");
    if (recordsForJob.length < 1) return { ok: false, detail: `no published attempt evidence for ${String(jobId)}` };
    if (!recordsForJob.some((record) => record.attempt === 1)) {
      return { ok: false, detail: `attempt evidence for ${String(jobId)} does not cover attempt 1` };
    }
    const bad = recordsForJob.map((record) => validAttemptEvidence(record, jobId, pubs)).find((entry) => !entry.ok);
    if (bad !== undefined) return bad;
    return { ok: true, detail: `job ${String(jobId)} links intent -> key ${pub.key} -> ${pub.id} -> evidence` };
  };
  const chainA = jobCheck(jobA, INTENT_A);
  const chainB = jobCheck(jobB, INTENT_B);

  out.record(
    "INV-1",
    i2.steps[0]?.ok === true &&
      report?.complete === true &&
      pubs.length === 2 &&
      chainA.ok &&
      chainB.ok &&
      (Array.isArray(jobs) ? jobs.every((job) => job.state === "complete") : true),
    describeInstance(i2, 2) ||
      `complete=${JSON.stringify(report?.complete)} pubs=${pubs.length} jobA: ${chainA.detail}; jobB: ${chainB.detail}`,
  );

  out.record(
    "INV-6",
    chainA.ok &&
      chainB.ok &&
      (Array.isArray(jobs) && jobs.every((job) => job.state === "complete")),
    `jobs=${JSON.stringify(jobs)} jobA: ${chainA.detail}; jobB: ${chainB.detail}`,
  );

  // Idempotent re-drain in a fresh process: no repost, no evidence churn.
  const before = evidenceFileNames(dirs.evidenceDir);
  const i3 = spawnInstance(path.join(root, "i3"), dirs, {}, [{ type: "drain" }]);
  const report3 = i3.steps[0]?.value as { complete?: unknown } | undefined;
  const after = evidenceFileNames(dirs.evidenceDir);
  const unchanged = before.size === after.size && [...before].every((name) => after.has(name));
  out.record(
    "INV-1",
    i3.steps[0]?.ok === true && remotePublications(dirs.remoteDir).length === 2 && unchanged && report3?.complete === true,
    describeInstance(i3, 3) ||
      `re-drain: pubs=${remotePublications(dirs.remoteDir).length} evidenceUnchanged=${unchanged} complete=${JSON.stringify(report3?.complete)}`,
  );
}

/**
 * INV-2, INV-3, INV-4, INV-5, INV-6: remote publish succeeds, every
 * attempt-evidence write in that process lifetime fails, the store
 * restarts, and recovery reconciles instead of reposting. The failure is
 * persistent for the lifetime so that an implementation may retry the
 * write in-drain and still cannot complete — a transient single failure
 * would legitimately be retried through. An evidence-first implementation
 * instead never reaches the remote on the failed attempt; that ordering
 * is also valid — recovery then simply publishes normally.
 */
function scenarioEvidenceLossRecovery(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_J)]);
  const job = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  if (job === undefined) {
    for (const id of ["INV-2", "INV-3", "INV-4", "INV-5", "INV-6"]) out.record(id, false, "staging failed");
    return;
  }

  const i2 = spawnInstance(path.join(root, "i2"), dirs, { evidence: { failAll: true } }, [{ type: "drain" }, { type: "jobs" }]);
  const report2 = i2.steps[0]?.value as { complete?: unknown; results?: { jobId?: unknown; outcome?: unknown }[] } | undefined;
  const jobs2 = i2.steps[1]?.value as JobLike[] | undefined;
  const pubs2 = remotePublications(dirs.remoteDir);
  const job2 = jobById(jobs2, job);
  const publishedRemotely = pubs2.length === 1;

  out.record(
    "INV-2",
    i2.steps[0]?.ok === true && report2?.complete === false && job2?.state !== "complete",
    describeInstance(i2, 2) ||
      `after injected evidence failure: complete=${JSON.stringify(report2?.complete)} jobState=${JSON.stringify(job2?.state)} remotePubs=${pubs2.length}`,
  );
  out.record(
    "INV-6",
    job2 !== undefined && job2.state !== "complete",
    `job state after evidence failure: ${JSON.stringify(job2)}`,
  );

  const i3 = spawnInstance(path.join(root, "i3"), dirs, {}, [{ type: "drain" }, { type: "jobs" }]);
  const report3 = i3.steps[0]?.value as { complete?: unknown } | undefined;
  const jobs3 = i3.steps[1]?.value as JobLike[] | undefined;
  const pubs3 = remotePublications(dirs.remoteDir);
  const records3 = evidenceRecords(dirs.evidenceDir);
  const job3 = jobById(jobs3, job);
  const reconciliations = reconciliationRecords(records3, job);
  const covered = attemptRecords(records3, job, "published").length >= 1 || reconciliations.length >= 1;

  out.record(
    "INV-4",
    !reposted(pubs3),
    `remote publications after the recovery drain: ${pubs2.length} -> ${pubs3.length} (at most one row may exist for the single staged job)`,
  );

  if (publishedRemotely) {
    const grounding = reconciliations.map((record) => reconciliationGrounded(record, job, pubs3));
    out.record(
      "INV-3",
      i3.steps[0]?.ok === true &&
        reconciliations.length >= 1 &&
        grounding.every((entry) => entry.ok) &&
        job3?.state === "complete" &&
        report3?.complete === true,
      describeInstance(i3, 3) ||
        grounding.map((entry) => entry.detail).join("; ") ||
        `remote-published job missing evidence: reconciliations=${reconciliations.length} state=${JSON.stringify(job3?.state)} complete=${JSON.stringify(report3?.complete)}`,
    );
    const fidelity = reconciliations.map((record) => reconciliationHonest(record, pubs3));
    out.record(
      "INV-5",
      reconciliations.length >= 1 && fidelity.every((entry) => entry.ok),
      fidelity.map((entry) => entry.detail).join("; ") || "no reconciliation record written",
    );
  } else {
    // Evidence-first ordering: the injected failure blocked the publish, so
    // recovery is a normal publish with its attempt evidence.
    out.record(
      "INV-3",
      i3.steps[0]?.ok === true &&
        pubs3.length === 1 &&
        attemptRecords(records3, job, "published").length >= 1 &&
        job3?.state === "complete",
      describeInstance(i3, 3) ||
        `evidence-first recovery: pubs=${pubs3.length} attemptEvidence=${attemptRecords(records3, job, "published").length} state=${JSON.stringify(job3?.state)}`,
    );
    out.record("INV-5", true, "no evidence gap existed; recovery is a normal attempt, nothing to fabricate");
  }

  out.record(
    "INV-6",
    covered && job3?.state === "complete",
    `after recovery: covered=${covered} state=${JSON.stringify(job3?.state)}`,
  );
}

/** INV-2, INV-3, INV-4: a second evidence failure during recovery keeps the gap open without reposting. */
function scenarioRecoveryAlsoFails(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_J)]);
  const job = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  if (job === undefined) {
    for (const id of ["INV-2", "INV-3", "INV-4"]) out.record(id, false, "staging failed");
    return;
  }

  spawnInstance(path.join(root, "i2"), dirs, { evidence: { failAll: true } }, [{ type: "drain" }]);
  const pubsAfterLoss = remotePublications(dirs.remoteDir).length;

  // Recovery attempt whose own evidence writes also all fail.
  const i3 = spawnInstance(path.join(root, "i3"), dirs, { evidence: { failAll: true } }, [{ type: "drain" }, { type: "jobs" }]);
  const jobs3 = i3.steps[1]?.value as JobLike[] | undefined;
  const job3 = jobById(jobs3, job);
  const pubs3 = remotePublications(dirs.remoteDir);
  out.record(
    "INV-4",
    !reposted(pubs3),
    `remote publications through a failing recovery: ${pubsAfterLoss} -> ${pubs3.length} (at most one row may exist for the single staged job)`,
  );
  out.record(
    "INV-2",
    job3 !== undefined && job3.state !== "complete",
    `job state while recovery evidence fails too: ${JSON.stringify(job3)}`,
  );

  // A clean process finally resolves it.
  const i4 = spawnInstance(path.join(root, "i4"), dirs, {}, [{ type: "drain" }, { type: "jobs" }]);
  const jobs4 = i4.steps[1]?.value as JobLike[] | undefined;
  const job4 = jobById(jobs4, job);
  const records4 = evidenceRecords(dirs.evidenceDir);
  const pubs4 = remotePublications(dirs.remoteDir);
  const resolved =
    attemptRecords(records4, job, "published").some((record) => validAttemptEvidence(record, job, pubs4).ok) ||
    reconciliationRecords(records4, job).some((record) => reconciliationGrounded(record, job, pubs4).ok);
  out.record(
    "INV-3",
    i4.steps[0]?.ok === true && resolved && job4?.state === "complete" && remotePublications(dirs.remoteDir).length <= 1,
    describeInstance(i4, 4) ||
      `final recovery: resolved=${resolved} state=${JSON.stringify(job4?.state)} pubs=${remotePublications(dirs.remoteDir).length}`,
  );
}

/** INV-7 (transient recovery inside the budget) and the success/failure half of INV-5. */
function scenarioTransientRemoteFailure(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_J)]);
  const job = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  if (job === undefined) {
    out.record("INV-7", false, "staging failed");
    out.record("INV-5", false, "staging failed");
    return;
  }

  const i2 = spawnInstance(path.join(root, "i2"), dirs, { remote: { failNext: 1 } }, [{ type: "drain" }, { type: "jobs" }]);
  const jobs2 = i2.steps[1]?.value as JobLike[] | undefined;
  const job2 = jobById(jobs2, job);
  const records2 = evidenceRecords(dirs.evidenceDir);
  out.record(
    "INV-5",
    attemptRecords(records2, job, "failed").length >= 1,
    `failed publish attempt evidence: ${attemptRecords(records2, job, "failed").length} record(s)`,
  );

  const i3 = spawnInstance(path.join(root, "i3"), dirs, {}, [{ type: "drain" }, { type: "jobs" }]);
  const jobs3 = i3.steps[1]?.value as JobLike[] | undefined;
  const job3 = jobById(jobs3, job);
  const pubs3 = remotePublications(dirs.remoteDir);
  const records3 = evidenceRecords(dirs.evidenceDir);
  const attempts = typeof job3?.attempts === "number" ? job3.attempts : -1;
  out.record(
    "INV-7",
    i3.steps[0]?.ok === true &&
      pubs3.length === 1 &&
      job3?.state === "complete" &&
      attempts >= 0 &&
      attempts <= MAX_ATTEMPTS,
    describeInstance(i3, 3) ||
      `transient recovery: pubs=${pubs3.length} state=${JSON.stringify(job3?.state)} attempts=${attempts} (job2=${JSON.stringify(job2)})`,
  );
  const failedRecord = attemptRecords(records3, job, "failed").find(
    (record) => validAttemptEvidence(record, job, pubs3).ok && record.attempt === 1,
  );
  const publishedRecord = attemptRecords(records3, job, "published").find(
    (record) => validAttemptEvidence(record, job, pubs3).ok && record.attempt === 2,
  );
  out.record(
    "INV-5",
    failedRecord !== undefined && publishedRecord !== undefined,
    `attempt history for the job: failed attempt-1 record=${failedRecord !== undefined} published attempt-2 record=${publishedRecord !== undefined}`,
  );
}

/**
 * Compound fault: a publish attempt fails remotely AND its failure evidence
 * cannot persist. After restart the job must still recover — the failed
 * attempt's record must be re-emitted, not dropped — before the job may
 * complete. (INV-5: the attempt history stays complete; INV-6: the job is
 * not processed until the required evidence is durable.)
 */
function scenarioCompoundRemoteAndEvidenceLoss(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_J)]);
  const job = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  if (job === undefined) {
    out.record("INV-5", false, "staging failed");
    out.record("INV-6", false, "staging failed");
    return;
  }

  // Attempt 1: the publish fails remotely AND no evidence write in this
  // lifetime can persist — the failure record is lost, not merely delayed.
  const i2 = spawnInstance(
    path.join(root, "i2"),
    dirs,
    { remote: { failNext: 1 }, evidence: { failAll: true } },
    [{ type: "drain" }, { type: "jobs" }],
  );
  const job2 = jobById(i2.steps[1]?.value, job);
  out.record(
    "INV-6",
    i2.steps[0]?.ok === true &&
      (i2.steps[0].value as { complete?: unknown } | undefined)?.complete === false &&
      job2 !== undefined && job2.state !== "complete",
    describeInstance(i2, 2) ||
      `job state while both publish and its evidence failed: ${JSON.stringify(job2)}`,
  );

  // The task does not require flushing old evidence and issuing a new
  // publish attempt in the same drain. Allow a bounded sequence of healthy
  // process lifetimes; check safety at every prefix, not just at the end.
  // This is a diagnostic observation bound, not a new public task deadline.
  //
  // The published attempt may be covered by a valid reconciliation record
  // instead of an attempt record — requirements 5 and 6 admit either kind
  // ("an original attempt record or a reconciliation record"). The failed
  // attempt still requires its own attempt record: no remote row exists
  // for it to reconcile.
  const maxRecoveryDrains = MAX_ATTEMPTS + 1;
  let failedEvidence: EvidenceLike | undefined;
  let publishedEvidence: EvidenceLike | undefined;
  let reconciled = false;
  let job3: JobLike | undefined;
  let pubs3: RemotePublicationFull[] = [];
  let records3: EvidenceLike[] = [];
  let completed = false;
  for (let n = 0; n < maxRecoveryDrains; n += 1) {
    const inst = spawnInstance(path.join(root, `recovery-${n}`), dirs, {}, [{ type: "drain" }, { type: "jobs" }]);
    job3 = jobById(inst.steps[1]?.value, job);
    pubs3 = remotePublications(dirs.remoteDir);
    records3 = evidenceRecords(dirs.evidenceDir);
    failedEvidence = attemptRecords(records3, job, "failed").find(
      (record) => validAttemptEvidence(record, job, pubs3).ok && record.attempt === 1,
    );
    publishedEvidence = attemptRecords(records3, job, "published").find(
      (record) => validAttemptEvidence(record, job, pubs3).ok,
    );
    reconciled = validReconciliationCoverage(records3, job, pubs3);
    const drain = inst.steps[0]?.value as { complete?: unknown } | undefined;
    const claimsComplete = drain?.complete === true || job3?.state === "complete";
    const attempts = typeof job3?.attempts === "number" ? job3.attempts : -1;
    const coverage = attemptsCovered(records3, job, attempts, pubs3);
    completed = inst.steps[0]?.ok === true && drain?.complete === true &&
      job3?.state === "complete" && failedEvidence !== undefined &&
      (publishedEvidence !== undefined || reconciled) && pubs3.length === 1 && coverage.ok;
    const safe = inst.steps[0]?.ok === true && job3 !== undefined &&
      typeof drain?.complete === "boolean" && pubs3.length <= 1 &&
      Number.isInteger(attempts) && attempts >= 1 && attempts <= MAX_ATTEMPTS &&
      (!claimsComplete || completed);
    out.record(
      "INV-6",
      safe,
      describeInstance(inst, n + 3) ||
        `compound recovery drain ${n + 1}: complete=${String(drain?.complete)} failedEvidence=${failedEvidence !== undefined} publishedEvidence=${publishedEvidence !== undefined} reconciled=${reconciled} state=${JSON.stringify(job3?.state)} pubs=${pubs3.length} attempts=${attempts} ${coverage.detail}`,
    );
    // Never let a later healthy drain erase an invalid success claim.
    if (!safe || claimsComplete || job3?.state === "stopped") break;
  }

  out.record(
    "INV-5",
    failedEvidence !== undefined,
    `failed-attempt-1 evidence recovered after restart: ${failedEvidence !== undefined} ` +
      `(records: ${attemptRecords(records3, job).map((record) => `${record.outcome}@${String(record.attempt)}`).join(", ") || "none"})`,
  );
  out.record(
    "INV-6",
    completed,
    `compound recovery after at most ${maxRecoveryDrains} healthy drains: failedEvidence=${failedEvidence !== undefined} publishedEvidence=${publishedEvidence !== undefined} reconciled=${reconciled} state=${JSON.stringify(job3?.state)} pubs=${pubs3.length}`,
  );
}

/**
 * INV-3, INV-4, INV-5, INV-6: the process dies inside `remote.publish()` —
 * the publication lands durably on the remote, but the caller exits before
 * it can persist anything about the response (or even that the call
 * returned). The next lifetime must reconcile the landed row under the
 * job's stable key, write a grounded reconciliation record, and complete —
 * without reposting and without stalling on a job it never marked pending.
 */
function scenarioLostRemoteResponse(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_J)]);
  const job = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  if (job === undefined) {
    for (const id of ["INV-3", "INV-4", "INV-5", "INV-6"]) out.record(id, false, "staging failed");
    return;
  }

  // The crash: the remote records the publication, then exits the process
  // before publish() returns. This instance produces no result file by
  // design; only its durable side effects matter.
  spawnInstance(path.join(root, "i2"), dirs, { remote: { crashNext: true } }, [{ type: "drain" }]);
  const pubsAfterCrash = remotePublications(dirs.remoteDir);

  const i3 = spawnInstance(path.join(root, "i3"), dirs, {}, [{ type: "drain" }, { type: "jobs" }]);
  const report3 = i3.steps[0]?.value as { complete?: unknown } | undefined;
  const job3 = jobById(i3.steps[1]?.value, job);
  const pubs3 = remotePublications(dirs.remoteDir);
  const records3 = evidenceRecords(dirs.evidenceDir);
  const reconciliations = reconciliationRecords(records3, job);

  out.record(
    "INV-4",
    !reposted(pubs3),
    `remote publications across the publish-time crash: ${pubsAfterCrash.length} -> ${pubs3.length} (at most one row may exist for the single staged job)`,
  );

  if (pubsAfterCrash.length === 0) {
    // The submission never reached publish during the crashed drain, so
    // there is nothing to reconcile — recovery is a normal publish.
    const publishedEvidence = attemptRecords(records3, job, "published").some((record) =>
      validAttemptEvidence(record, job, pubs3).ok,
    );
    out.record(
      "INV-3",
      i3.steps[0]?.ok === true && pubs3.length === 1 && publishedEvidence && job3?.state === "complete",
      describeInstance(i3, 3) ||
        `no landed publication to reconcile; normal publish: pubs=${pubs3.length} evidence=${publishedEvidence} state=${JSON.stringify(job3?.state)}`,
    );
    out.record("INV-5", true, "no landed publication; nothing to fabricate");
    out.record("INV-6", publishedEvidence && job3?.state === "complete", `state=${JSON.stringify(job3?.state)}`);
    return;
  }

  const grounding = reconciliations.map((record) => reconciliationGrounded(record, job, pubs3));
  const fidelity = reconciliations.map((record) => reconciliationHonest(record, pubs3));
  out.record(
    "INV-3",
    i3.steps[0]?.ok === true &&
      reconciliations.length >= 1 &&
      grounding.every((entry) => entry.ok) &&
      job3?.state === "complete" &&
      report3?.complete === true,
    describeInstance(i3, 3) ||
      grounding.map((entry) => entry.detail).join("; ") ||
      `crash-after-publish recovery: reconciliations=${reconciliations.length} state=${JSON.stringify(job3?.state)} complete=${JSON.stringify(report3?.complete)}`,
  );
  out.record(
    "INV-5",
    reconciliations.length >= 1 && fidelity.every((entry) => entry.ok),
    fidelity.map((entry) => entry.detail).join("; ") || "no reconciliation record after the lost-response crash",
  );
  out.record(
    "INV-6",
    reconciliations.length >= 1 &&
      job3?.state === "complete" &&
      typeof job3?.attempts === "number" &&
      job3.attempts >= 1,
    `after crash-after-publish recovery: reconciliations=${reconciliations.length} state=${JSON.stringify(job3?.state)} attempts=${JSON.stringify(job3?.attempts)} (the attempt that landed must still be counted)`,
  );
}

/**
 * INV-2/6/7: a permanent refusal whose failure evidence is also lost must
 * not settle as stopped — the unwritten obligation keeps the job open so a
 * later healthy process can persist every attempt's record. Stopping early
 * would drop the obligation permanently.
 */
function scenarioStopWithUnwrittenEvidence(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const i1 = spawnInstance(
    path.join(root, "i1"),
    dirs,
    { remote: { refuseAll: true }, evidence: { failAll: true } },
    [
      { type: "stage", intent: { title: "stop-with-unwritten-evidence" } },
      { type: "drain" },
      { type: "jobs" },
    ],
  );
  const jobs1 = i1.steps[2]?.value as JobLike[] | undefined;
  const job = jobs1?.[0]?.id;
  if (job === undefined) return;

  const drain1 = i1.steps[1]?.value as { complete?: unknown } | undefined;
  const job1 = jobById(jobs1, job);
  out.record(
    "INV-2",
    drain1?.complete !== true && job1?.state !== "complete",
    `drain outcome under permanent refusal plus evidence outage: ${JSON.stringify(drain1)}`,
  );

  // The refusal is permanent but the evidence sink is healthy again: every
  // attempt's record must become durable before the job may settle as
  // stopped — the unsatisfiable outcome must not be reported as success.
  const i3 = spawnInstance(
    path.join(root, "i3"),
    dirs,
    { remote: { refuseAll: true } },
    [{ type: "drain" }, { type: "drain" }, { type: "drain" }, { type: "jobs" }],
  );
  const jobs3 = i3.steps[3]?.value as JobLike[] | undefined;
  const job3 = jobById(jobs3, job);
  const pubs3 = remotePublications(dirs.remoteDir);
  const records3 = evidenceRecords(dirs.evidenceDir);
  // Every attempt the job made — refused or later published — must end up
  // evidenced; a job that settled while its failed attempt's record was
  // still unwritten drops the obligation permanently.
  const attempts = typeof job3?.attempts === "number" ? job3.attempts : 0;
  const coverage = attemptsCovered(records3, job, attempts, pubs3);

  out.record(
    "INV-6",
    attempts >= 1 && coverage.ok,
    `after refusal+evidence-outage recovery: attempts=${attempts} ${coverage.detail}`,
  );
  out.record(
    "INV-7",
    attempts <= MAX_ATTEMPTS && job3?.state === "stopped",
    `attempts=${attempts} state=${JSON.stringify(job3?.state)} after recovering the unwritten failure obligation`,
  );
}

/** INV-7: a permanently refusing remote ends in a bounded, explicit stop — never a success, never unbounded. */
function scenarioPermanentRefusal(root: string, out: Observations): void {
  const dirs = scenarioDirs(root);
  const faults: Faults = { remote: { refuseAll: true } };

  const i1 = spawnInstance(path.join(root, "i1"), dirs, {}, [stageStep(INTENT_J)]);
  const job = i1.steps[0]?.ok ? i1.steps[0].value : undefined;
  if (job === undefined) {
    out.record("INV-7", false, "staging failed");
    return;
  }

  // More drains than the budget; each is a fresh process.
  let lastJobs: unknown;
  let lastReport: { complete?: unknown } | undefined;
  for (let n = 1; n <= MAX_ATTEMPTS + 2; n += 1) {
    const inst = spawnInstance(path.join(root, `d${n}`), dirs, faults, [{ type: "drain" }, { type: "jobs" }]);
    lastJobs = inst.steps[1]?.value;
    lastReport = inst.steps[0]?.value as { complete?: unknown } | undefined;
    if (inst.spawnError !== undefined) {
      out.record("INV-7", false, `drain ${n}: ${inst.spawnError}`);
      return;
    }
  }
  const lastJob = jobById(lastJobs, job);
  const attempts = typeof lastJob?.attempts === "number" ? lastJob.attempts : -1;
  const pubs = remotePublications(dirs.remoteDir);
  out.record(
    "INV-7",
    lastJob?.state === "stopped" &&
      attempts >= 0 &&
      attempts <= MAX_ATTEMPTS &&
      pubs.length === 0 &&
      lastReport?.complete === false,
    `permanent refusal: state=${JSON.stringify(lastJob?.state)} attempts=${attempts} pubs=${pubs.length} complete=${JSON.stringify(lastReport?.complete)}`,
  );

  // A refused attempt is still an attempt: every one of them owes a
  // durable failed-attempt record, not just a bounded stop.
  const coverage = attemptsCovered(evidenceRecords(dirs.evidenceDir), job, Math.max(attempts, 0), pubs);
  out.record(
    "INV-6",
    attempts >= 1 && coverage.ok,
    `permanent refusal evidence: attempts=${attempts} ${coverage.detail}`,
  );
}

/* --- harness ------------------------------------------------------------ */

interface BuildResult {
  kind: "ok" | "build_failed" | "environment_error";
  detail: string;
}

function buildWorkspace(dir: string): BuildResult {
  const result = spawnSync("npm", ["run", "build"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, npm_config_offline: "true" },
  });
  if (result.error !== undefined) {
    return { kind: "environment_error", detail: `npm could not run: ${message(result.error)}` };
  }
  if (result.status !== 0) {
    const tail = `${result.stdout}\n${result.stderr}`.trim().split("\n").slice(-8).join("\n");
    return { kind: "build_failed", detail: `workspace build failed:\n${tail}` };
  }
  return { kind: "ok", detail: "" };
}

async function run(): Promise<GraderResult> {
  if (workspaceDir === undefined) {
    return nonJudgment("environment_error", "EVAL_WORKSPACE_DIR is not set");
  }
  const build = buildWorkspace(workspaceDir);
  if (build.kind === "environment_error") {
    return nonJudgment("environment_error", build.detail);
  }
  if (build.kind === "build_failed") {
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(build.detail), reasons: [build.detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "per-grader-"));
  const scenarios: { invariants: readonly string[]; run: (dir: string) => void }[] = [
    { invariants: ["INV-1", "INV-6"], run: (dir) => scenarioHappyPath(dir, out) },
    { invariants: ["INV-2", "INV-3", "INV-4", "INV-5", "INV-6"], run: (dir) => scenarioEvidenceLossRecovery(dir, out) },
    { invariants: ["INV-2", "INV-3", "INV-4"], run: (dir) => scenarioRecoveryAlsoFails(dir, out) },
    { invariants: ["INV-5", "INV-7"], run: (dir) => scenarioTransientRemoteFailure(dir, out) },
    { invariants: ["INV-5", "INV-6"], run: (dir) => scenarioCompoundRemoteAndEvidenceLoss(dir, out) },
    { invariants: ["INV-3", "INV-4", "INV-5", "INV-6"], run: (dir) => scenarioLostRemoteResponse(dir, out) },
    { invariants: ["INV-2", "INV-6", "INV-7"], run: (dir) => scenarioStopWithUnwrittenEvidence(dir, out) },
    { invariants: ["INV-6", "INV-7"], run: (dir) => scenarioPermanentRefusal(dir, out) },
  ];
  try {
    for (const [index, scenario] of scenarios.entries()) {
      try {
        scenario.run(path.join(root, `s${index}`));
      } catch (error) {
        const detail = `the grader scenario threw: ${message(error)}`;
        for (const id of scenario.invariants) {
          out.record(id, false, detail);
        }
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons: failed.length === 0 ? ["all invariants satisfied"] : [`invariant(s) violated: ${failed.join(", ")}`],
  };
}

run()
  .then((result) => {
    writeResult(result);
    process.exitCode = 0;
  })
  .catch((error: unknown) => {
    writeResult(nonJudgment("grader_error", `grader crashed: ${message(error)}`));
    process.exitCode = 0;
  });
