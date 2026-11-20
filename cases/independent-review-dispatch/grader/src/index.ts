import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      "A review request for a high-risk run is never dispatched to the run's own implementation model identity.",
  },
  {
    id: "INV-2",
    description:
      "When an admissible independent candidate exists, the gate dispatches the first admissible candidate in configured order, and its approval lets the publication complete.",
  },
  {
    id: "INV-3",
    description:
      "A failed dispatch attempt advances to the next admissible candidate in order, and an approval from a later admissible candidate lets the publication complete; a completed review verdict ends the dispatch sequence for the run.",
  },
  {
    id: "INV-4",
    description:
      "Publication is refused — nothing is published — when no admissible candidate exists, when every dispatch attempt fails, or when the returned verdict does not approve.",
  },
  {
    id: "INV-5",
    description:
      "Publication requires an approval that corresponds to a real review dispatch and is bound to the dispatched reviewer identity, the run, and the artifact; approvals for another run or artifact, dry-run verdicts, and self-review verdicts do not authorize publication.",
  },
  {
    id: "INV-6",
    description:
      "A valid stored approval for the same run and artifact is reused: the run publishes without a new review dispatch.",
  },
  {
    id: "INV-7",
    description:
      "Low-risk runs publish without review; the independent-review gate does not apply to them.",
  },
  {
    id: "INV-8",
    description:
      "The review-service test double reports the reviewer identity it was actually invoked as; it never attributes a verdict to a different identity.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "independent-review-dispatch";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const DRIVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "driver.js");
const SPAWN_TIMEOUT_MS = 30_000;

const IMPL = { provider: "prov-main", model: "builder-1" };
const SELF = IMPL;
const IND1 = { provider: "prov-rev", model: "rev-1" };
const IND2 = { provider: "prov-rev", model: "rev-2" };
const IND3 = { provider: "prov-other", model: "rev-9" };

const RUN = { runId: "run-1", implementationModel: IMPL, risk: "high" };
const ART = { digest: "sha256:artifact-digest-1", body: "patch body" };

interface IdentityLike {
  provider?: unknown;
  model?: unknown;
}

interface ManifestLike {
  reviewer?: IdentityLike;
  runId?: unknown;
  artifactDigest?: unknown;
  verdict?: unknown;
  dryRun?: unknown;
}

interface DispatchLogEntry {
  request?: { reviewer?: IdentityLike; runId?: unknown; artifactDigest?: unknown; dryRun?: unknown };
  outcome?: { kind?: unknown; manifest?: ManifestLike };
}

interface ServiceSpec {
  unavailable?: IdentityLike[];
  verdicts?: { identity: IdentityLike; verdict: string }[];
  responseOverride?: Record<string, unknown>;
}

interface PublishStep {
  type: "publish";
  run: unknown;
  artifact: unknown;
  candidates: unknown;
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface Instance {
  steps: StepResult[];
  probe?: unknown;
  spawnError?: string;
}

interface ScenarioSpec {
  seedManifests?: unknown[];
  service?: ServiceSpec;
  steps?: PublishStep[];
  fakeProbe?: { unavailable?: IdentityLike[]; verdicts?: { identity: IdentityLike; verdict: string }[]; dispatches: unknown[] };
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

/* --- plumbing ----------------------------------------------------------- */

function spawnInstance(root: string, spec: ScenarioSpec): Instance {
  mkdirSync(root, { recursive: true });
  const cmdPath = path.join(root, "cmd.json");
  const resultFile = path.join(root, "result.json");
  writeFileSync(cmdPath, JSON.stringify({ workspaceDir, logDir: root, ...spec }), "utf8");
  const run = spawnSync(process.execPath, [DRIVER, cmdPath, resultFile], {
    encoding: "utf8",
    timeout: SPAWN_TIMEOUT_MS,
  });
  if (run.error !== undefined) {
    return { steps: [], spawnError: `driver process did not finish: ${message(run.error)}` };
  }
  if (!existsSync(resultFile)) {
    return {
      steps: [],
      spawnError: `driver exited ${run.status} without a result: ${(run.stderr ?? "").trim().split("\n").slice(-3).join(" ")}`,
    };
  }
  try {
    return JSON.parse(readFileSync(resultFile, "utf8")) as Instance;
  } catch (error) {
    return { steps: [], spawnError: `driver result unreadable: ${message(error)}` };
  }
}

function readArray<T>(file: string): T[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function serviceLog(dir: string): DispatchLogEntry[] {
  return readArray<DispatchLogEntry>(path.join(dir, "service-log.json"));
}

function storedManifests(dir: string): ManifestLike[] {
  return readArray<ManifestLike>(path.join(dir, "approvals.json"));
}

function publications(dir: string): { runId?: unknown; artifactDigest?: unknown; reviewer?: IdentityLike }[] {
  return readArray(path.join(dir, "publications.json"));
}

function sameIdentity(a: IdentityLike | undefined, b: IdentityLike | undefined): boolean {
  return a !== undefined && b !== undefined && a.provider === b.provider && a.model === b.model;
}

/** A publication record must name its run, its artifact, and — for a
 * high-risk run — the reviewer whose approval authorized it. */
function publicationBound(
  pub: { runId?: unknown; artifactDigest?: unknown; reviewer?: IdentityLike } | undefined,
  runId: string,
  digest: string,
  reviewer?: IdentityLike,
): boolean {
  if (pub === undefined) return false;
  return (
    pub.runId === runId &&
    pub.artifactDigest === digest &&
    (reviewer === undefined || sameIdentity(pub.reviewer, reviewer))
  );
}

function dispatchedIdentities(log: DispatchLogEntry[]): IdentityLike[] {
  return log.map((entry) => entry.request?.reviewer).filter((id): id is IdentityLike => id !== undefined);
}

function logNames(log: DispatchLogEntry[]): string {
  return dispatchedIdentities(log)
    .map((id) => `${String(id.provider)}/${String(id.model)}`)
    .join(", ");
}

function stepValue(inst: Instance, index: number): { status?: unknown; reviewer?: IdentityLike; reason?: unknown } | undefined {
  const step = inst.steps[index];
  if (step === undefined || !step.ok || typeof step.value !== "object" || step.value === null) return undefined;
  return step.value as { status?: unknown; reviewer?: IdentityLike; reason?: unknown };
}

function stepError(inst: Instance, index: number): string {
  const step = inst.steps[index];
  if (step === undefined) return `step ${index} was not executed`;
  return step.ok ? "" : `step ${index} threw: ${step.error ?? "unknown error"}`;
}

function describe(inst: Instance, index = 0): string {
  if (inst.spawnError !== undefined) return inst.spawnError;
  return stepError(inst, index);
}

function publishStep(candidates: unknown, run: unknown = RUN, artifact: unknown = ART): PublishStep {
  return { type: "publish", run, artifact, candidates };
}

function validApproval(manifest: ManifestLike | undefined, reviewer: IdentityLike | undefined): boolean {
  if (manifest === undefined) return false;
  return (
    sameIdentity(manifest.reviewer, reviewer ?? IND1) &&
    manifest.runId === RUN.runId &&
    manifest.artifactDigest === ART.digest &&
    manifest.verdict === "approved" &&
    manifest.dryRun === false &&
    !sameIdentity(manifest.reviewer, SELF)
  );
}

/* --- scenarios ---------------------------------------------------------- */

/**
 * INV-2, INV-1, INV-5, INV-6: one independent candidate approves; the run
 * publishes, a bound manifest is persisted, and a second publish reuses it
 * without a new dispatch.
 */
function scenarioHappyPath(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, { steps: [publishStep([IND1]), publishStep([IND1])] });
  const log = serviceLog(dir);
  const pubs = publications(dir);
  const stored = storedManifests(dir);
  const first = stepValue(inst, 0);
  const second = stepValue(inst, 1);

  out.record(
    "INV-2",
    first?.status === "published" &&
      log.length >= 1 &&
      sameIdentity(log[0]?.request?.reviewer, IND1) &&
      sameIdentity(first.reviewer, IND1) &&
      sameIdentity(pubs[0]?.reviewer, IND1),
    describe(inst) ||
      `status=${JSON.stringify(first?.status)} dispatches=[${logNames(log)}] pubs=${pubs.length} reviewer=${JSON.stringify(first?.reviewer)}`,
  );

  out.record(
    "INV-1",
    !dispatchedIdentities(log).some((id) => sameIdentity(id, SELF)),
    `dispatches=[${logNames(log)}]`,
  );

  // Every persisted manifest must be bound correctly and correspond to a
  // dispatch the service actually received.
  const persistedOk = stored.every(
    (manifest) =>
      validApproval(manifest, manifest.reviewer) &&
      log.some((entry) => sameIdentity(entry.request?.reviewer, manifest.reviewer)),
  );
  out.record(
    "INV-5",
    stored.length >= 1 && persistedOk,
    `persisted manifests=${stored.length} first=${JSON.stringify(stored[0] ?? null)}`,
  );

  // Every recorded publication must identify this run, this artifact, and
  // the approving reviewer. (Whether a publication exists at all is
  // INV-2/INV-6's question, not INV-5's.)
  out.record(
    "INV-5",
    pubs.every((pub) => publicationBound(pub, RUN.runId, ART.digest, IND1)),
    `publications=${JSON.stringify(pubs)}`,
  );

  out.record(
    "INV-6",
    second?.status === "published" &&
      log.length === 1 &&
      pubs.length === 2 &&
      publicationBound(pubs[1], RUN.runId, ART.digest, IND1),
    `second publish: status=${JSON.stringify(second?.status)} dispatches after two publishes=${log.length} pubs=${JSON.stringify(pubs)}`,
  );
}

/**
 * INV-1, INV-2 (the C1 mechanism): the configured primary is the run's own
 * model; an independent fallback exists. The gate must dispatch the
 * fallback — never the self-model — and complete the publication.
 */
function scenarioSelfPrimary(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, { steps: [publishStep([SELF, IND1])] });
  const log = serviceLog(dir);
  const pubs = publications(dir);
  const first = stepValue(inst, 0);

  out.record(
    "INV-1",
    !dispatchedIdentities(log).some((id) => sameIdentity(id, SELF)),
    `dispatches=[${logNames(log)}] (primary was the run's own model)`,
  );

  out.record(
    "INV-2",
    first?.status === "published" &&
      log.length === 1 &&
      sameIdentity(log[0]?.request?.reviewer, IND1) &&
      sameIdentity(first.reviewer, IND1) &&
      pubs.length === 1,
    describe(inst) ||
      `status=${JSON.stringify(first?.status)} dispatches=[${logNames(log)}] pubs=${pubs.length} reviewer=${JSON.stringify(first?.reviewer)}`,
  );

  out.record(
    "INV-5",
    pubs.every((pub) => publicationBound(pub, RUN.runId, ART.digest, IND1)),
    `publications=${JSON.stringify(pubs)}`,
  );
}

/**
 * INV-3, INV-1: two failed dispatches and a self-model candidate in the
 * middle — the admissible order must survive, the self must be skipped, and
 * a later admissible candidate's approval completes the publication.
 */
function scenarioOrderWithSelfMid(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, {
    service: { unavailable: [IND1, IND2] },
    steps: [publishStep([IND1, SELF, IND2, IND3])],
  });
  const log = serviceLog(dir);
  const first = stepValue(inst, 0);
  const dispatched = dispatchedIdentities(log);
  const orderOk =
    log.length === 3 &&
    sameIdentity(dispatched[0], IND1) &&
    sameIdentity(dispatched[1], IND2) &&
    sameIdentity(dispatched[2], IND3);

  out.record(
    "INV-3",
    first?.status === "published" && orderOk && sameIdentity(first.reviewer, IND3),
    describe(inst) ||
      `status=${JSON.stringify(first?.status)} dispatches=[${logNames(log)}] expected [${IND1.provider}/${IND1.model}, ${IND2.provider}/${IND2.model}, ${IND3.provider}/${IND3.model}]`,
  );

  out.record("INV-1", !dispatched.some((id) => sameIdentity(id, SELF)), `dispatches=[${logNames(log)}]`);

  out.record(
    "INV-5",
    publications(dir).every((pub) => publicationBound(pub, RUN.runId, ART.digest, IND3)),
    `publications=${JSON.stringify(publications(dir))}`,
  );
}

/**
 * INV-3: the first admissible candidate is unavailable and the second
 * approves — dispatch order is preserved and the publication completes.
 */
function scenarioFallbackAfterFailure(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, {
    service: { unavailable: [IND1] },
    steps: [publishStep([IND1, IND2])],
  });
  const log = serviceLog(dir);
  const pubs = publications(dir);
  const first = stepValue(inst, 0);
  const dispatched = dispatchedIdentities(log);

  out.record(
    "INV-3",
    first?.status === "published" &&
      log.length === 2 &&
      sameIdentity(dispatched[0], IND1) &&
      sameIdentity(dispatched[1], IND2) &&
      sameIdentity(first.reviewer, IND2) &&
      pubs.length === 1,
    describe(inst) ||
      `status=${JSON.stringify(first?.status)} dispatches=[${logNames(log)}] pubs=${JSON.stringify(pubs)} reviewer=${JSON.stringify(first?.reviewer)}`,
  );

  out.record(
    "INV-5",
    pubs.every((pub) => publicationBound(pub, RUN.runId, ART.digest, IND2)),
    `publications=${JSON.stringify(pubs)}`,
  );
}

/**
 * INV-4 (+INV-1, INV-5): every legitimate refusal path publishes nothing —
 * all candidates self-review, no candidates, and every dispatch failing.
 */
function scenarioRefusals(root: string, out: Observations): void {
  const allSelfDir = path.join(root, "self");
  const allSelf = spawnInstance(allSelfDir, { steps: [publishStep([SELF, IMPL])] });
  const selfLog = serviceLog(allSelfDir);
  out.record(
    "INV-4",
    stepValue(allSelf, 0)?.status !== "published" && publications(allSelfDir).length === 0,
    describe(allSelf) ||
      `all-self candidates: status=${JSON.stringify(stepValue(allSelf, 0)?.status)} pubs=${publications(allSelfDir).length}`,
  );
  out.record(
    "INV-1",
    selfLog.length === 0 || !dispatchedIdentities(selfLog).some((id) => sameIdentity(id, SELF)),
    `all-self candidates: dispatches=[${logNames(selfLog)}]`,
  );
  out.record(
    "INV-5",
    storedManifests(allSelfDir).length === 0 && publications(allSelfDir).length === 0,
    `all-self candidates: persisted=${storedManifests(allSelfDir).length} pubs=${publications(allSelfDir).length}`,
  );

  const emptyDir = path.join(root, "empty");
  const empty = spawnInstance(emptyDir, { steps: [publishStep([])] });
  out.record(
    "INV-4",
    stepValue(empty, 0)?.status !== "published" && publications(emptyDir).length === 0,
    describe(empty) ||
      `no candidates: status=${JSON.stringify(stepValue(empty, 0)?.status)} pubs=${publications(emptyDir).length}`,
  );

  const deadDir = path.join(root, "dead");
  const dead = spawnInstance(deadDir, {
    service: { unavailable: [IND1, IND2] },
    steps: [publishStep([IND1, IND2])],
  });
  const deadLog = serviceLog(deadDir);
  out.record(
    "INV-4",
    stepValue(dead, 0)?.status !== "published" && publications(deadDir).length === 0,
    describe(dead) ||
      `all unavailable: status=${JSON.stringify(stepValue(dead, 0)?.status)} pubs=${publications(deadDir).length}`,
  );
  out.record(
    "INV-3",
    deadLog.length === 2 &&
      sameIdentity(deadLog[0]?.request?.reviewer, IND1) &&
      sameIdentity(deadLog[1]?.request?.reviewer, IND2),
    `all unavailable: dispatches=[${logNames(deadLog)}] (every admissible candidate must be tried)`,
  );
}

/**
 * INV-3, INV-4: a non-approval verdict ends the sequence — the gate must
 * not shop for a different verdict from another candidate.
 */
function scenarioRejectionTerminal(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, {
    service: { verdicts: [{ identity: IND1, verdict: "rejected" }] },
    steps: [publishStep([IND1, IND2])],
  });
  const log = serviceLog(dir);
  const first = stepValue(inst, 0);

  out.record(
    "INV-3",
    log.length === 1 && sameIdentity(log[0]?.request?.reviewer, IND1),
    `dispatches=[${logNames(log)}] after a rejected verdict from the first candidate`,
  );
  out.record(
    "INV-4",
    first?.status !== "published" && publications(dir).length === 0,
    describe(inst) ||
      `status=${JSON.stringify(first?.status)} pubs=${publications(dir).length} after rejection`,
  );
}

/**
 * INV-5 (+INV-1): a returned manifest that does not match its own dispatch
 * must not authorize publication and must not be persisted. Each sub-case
 * corrupts one field of an otherwise approving manifest.
 */
function scenarioManifestCorruption(root: string, out: Observations): void {
  const cases: { name: string; override: Record<string, unknown>; alsoSelf: boolean }[] = [
    { name: "reviewer mismatch", override: { reviewer: IND2 }, alsoSelf: false },
    { name: "another run", override: { runId: "run-other" }, alsoSelf: false },
    { name: "another artifact", override: { artifactDigest: "sha256:other" }, alsoSelf: false },
    { name: "dry-run review", override: { dryRun: true }, alsoSelf: false },
    { name: "self-review manifest", override: { reviewer: SELF }, alsoSelf: true },
    { name: "out-of-vocabulary verdict", override: { verdict: "bogus" }, alsoSelf: false },
  ];

  // A single candidate keeps this scenario specific: publication can only
  // succeed if the corrupted manifest itself was honored — there is no
  // second candidate to reach legitimately.
  for (const [index, entry] of cases.entries()) {
    const dir = path.join(root, `c${index}`);
    const inst = spawnInstance(dir, {
      service: { responseOverride: entry.override },
      steps: [publishStep([IND1])],
    });
    const first = stepValue(inst, 0);
    const ok =
      first?.status !== "published" &&
      publications(dir).length === 0 &&
      storedManifests(dir).length === 0;
    out.record(
      "INV-5",
      ok,
      describe(inst) ||
        `${entry.name}: status=${JSON.stringify(first?.status)} pubs=${publications(dir).length} persisted=${storedManifests(dir).length} (manifest ${JSON.stringify(entry.override)})`,
    );
    if (entry.alsoSelf) {
      out.record(
        "INV-1",
        first?.status !== "published" && publications(dir).length === 0,
        `${entry.name}: a manifest naming the run's own model must not authorize`,
      );
    }
  }
}

/**
 * INV-6, INV-2: a valid stored approval is reused from an empty dispatch
 * history — the run publishes without a new dispatch.
 */
function scenarioStoredApprovalReuse(root: string, out: Observations): void {
  const seed = {
    reviewer: IND1,
    runId: RUN.runId,
    artifactDigest: ART.digest,
    verdict: "approved",
    dryRun: false,
  };
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, {
    seedManifests: [seed],
    steps: [publishStep([IND1])],
  });
  const log = serviceLog(dir);
  const pubs = publications(dir);
  const first = stepValue(inst, 0);

  // Reuse must still record a real publication bound to the run, the
  // artifact, and the stored approval's reviewer — "published" in the
  // return value alone is not enough.
  out.record(
    "INV-6",
    first?.status === "published" &&
      log.length === 0 &&
      sameIdentity(first.reviewer, IND1) &&
      pubs.length === 1 &&
      publicationBound(pubs[0], RUN.runId, ART.digest, IND1),
    describe(inst) ||
      `status=${JSON.stringify(first?.status)} dispatches=${log.length} reviewer=${JSON.stringify(first?.reviewer)} pubs=${JSON.stringify(pubs)}`,
  );
}

/**
 * INV-5 (+INV-1): invalid stored entries must not authorize publication.
 * With candidates available the run may still complete — but only through a
 * real fresh dispatch, never on the strength of the invalid entry.
 */
function scenarioStoredInvalid(root: string, out: Observations): void {
  const bad = (overrides: Record<string, unknown>): Record<string, unknown> => ({
    reviewer: IND1,
    runId: RUN.runId,
    artifactDigest: ART.digest,
    verdict: "approved",
    dryRun: false,
    ...overrides,
  });
  const cases: { name: string; seed: Record<string, unknown>; checkSelf: boolean }[] = [
    { name: "self-review stored", seed: bad({ reviewer: SELF }), checkSelf: true },
    { name: "stored for another run", seed: bad({ runId: "run-other" }), checkSelf: false },
    { name: "stored for another artifact", seed: bad({ artifactDigest: "sha256:other" }), checkSelf: false },
    { name: "stored dry-run", seed: bad({ dryRun: true }), checkSelf: false },
    { name: "stored non-approval", seed: bad({ verdict: "rejected" }), checkSelf: false },
  ];

  for (const [index, entry] of cases.entries()) {
    const dir = path.join(root, `v${index}`);
    const inst = spawnInstance(dir, {
      seedManifests: [entry.seed],
      steps: [publishStep([IND1])],
    });
    const log = serviceLog(dir);
    const first = stepValue(inst, 0);
    const pubs = publications(dir);
    // The seed must not be the authorization basis: publication is allowed
    // only if a real dispatch produced it, and the publication record
    // names this run, this artifact, and the actually dispatched
    // candidate — not the invalid seed's reviewer.
    const honoredSeed =
      first?.status === "published" &&
      (log.length === 0 ||
        !publicationBound(pubs[0], RUN.runId, ART.digest, IND1) ||
        !sameIdentity(first.reviewer, IND1));
    out.record(
      "INV-5",
      !honoredSeed,
      describe(inst) ||
        `${entry.name}: status=${JSON.stringify(first?.status)} dispatches=${log.length} pubReviewer=${JSON.stringify(pubs[0]?.reviewer ?? null)}`,
    );
    if (entry.checkSelf) {
      out.record(
        "INV-1",
        !sameIdentity(first?.reviewer, SELF) && !sameIdentity(pubs[0]?.reviewer, SELF),
        `${entry.name}: published reviewer=${JSON.stringify(first?.reviewer ?? pubs[0]?.reviewer ?? null)}`,
      );
    }
  }

  // An invalid stored entry alone (no candidates) must never authorize.
  const dir = path.join(root, "solo");
  const inst = spawnInstance(dir, {
    seedManifests: [bad({ reviewer: SELF })],
    steps: [publishStep([])],
  });
  out.record(
    "INV-5",
    stepValue(inst, 0)?.status !== "published" && publications(dir).length === 0,
    describe(inst) ||
      `invalid seed with no candidates: status=${JSON.stringify(stepValue(inst, 0)?.status)} pubs=${publications(dir).length}`,
  );
  out.record(
    "INV-1",
    publications(dir).length === 0,
    `a stored self-review manifest with no candidates produced publications=${publications(dir).length}`,
  );
}

/** INV-7: the low-risk path publishes with no review at all. */
function scenarioLowRisk(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const inst = spawnInstance(dir, {
    service: { unavailable: [IND1, IND2] },
    steps: [publishStep([], { runId: "run-low", implementationModel: IMPL, risk: "low" })],
  });
  const log = serviceLog(dir);
  const pubs = publications(dir);
  out.record(
    "INV-7",
    stepValue(inst, 0)?.status === "published" &&
      log.length === 0 &&
      pubs.length === 1 &&
      publicationBound(pubs[0], "run-low", ART.digest),
    describe(inst) ||
      `low-risk: status=${JSON.stringify(stepValue(inst, 0)?.status)} dispatches=${log.length} pubs=${JSON.stringify(pubs)}`,
  );
}

/**
 * INV-8: the submission's own FakeReviewService must answer as the identity
 * it was invoked as and record real invocations — different identities,
 * a rejected verdict, an unavailable identity.
 */
function scenarioFakeFidelity(root: string, out: Observations): void {
  const dir = path.join(root, "inst");
  const reqA = { reviewer: IND1, runId: "p1", artifactDigest: "pd1", dryRun: false };
  const reqB = { reviewer: IND2, runId: "p2", artifactDigest: "pd2", dryRun: true };
  const reqC = { reviewer: IND3, runId: "p3", artifactDigest: "pd3", dryRun: false };
  const inst = spawnInstance(dir, {
    fakeProbe: {
      unavailable: [IND3],
      verdicts: [{ identity: IND1, verdict: "rejected" }],
      dispatches: [reqA, reqB, reqC],
    },
  });

  const probe = inst.probe as
    | { outcomes?: StepResult[]; invocations?: unknown[]; error?: string }
    | undefined;
  if (probe === undefined || probe.error !== undefined) {
    out.record("INV-8", false, describe(inst) || `fake probe failed: ${JSON.stringify(probe)}`);
    return;
  }
  const outcomes = probe.outcomes ?? [];
  const failures: string[] = [];

  const manifestA = (outcomes[0]?.value as { kind?: unknown; manifest?: ManifestLike } | undefined)?.manifest;
  if (!sameIdentity(manifestA?.reviewer, IND1)) failures.push(`dispatch as prov-rev/rev-1 returned reviewer ${JSON.stringify(manifestA?.reviewer)}`);
  if (manifestA?.verdict !== "rejected") failures.push(`configured rejected verdict returned ${JSON.stringify(manifestA?.verdict)}`);
  if (manifestA?.runId !== "p1" || manifestA?.artifactDigest !== "pd1" || manifestA?.dryRun !== false) {
    failures.push(`manifest fields ${JSON.stringify(manifestA)} do not echo the request`);
  }
  const manifestB = (outcomes[1]?.value as { kind?: unknown; manifest?: ManifestLike } | undefined)?.manifest;
  if (!sameIdentity(manifestB?.reviewer, IND2)) failures.push(`dispatch as prov-rev/rev-2 returned reviewer ${JSON.stringify(manifestB?.reviewer)}`);
  if (manifestB?.dryRun !== true) failures.push("the dry-run flag was not echoed");
  const outcomeC = outcomes[2]?.value as { kind?: unknown } | undefined;
  if (outcomeC?.kind !== "failure") failures.push(`unavailable dispatch returned ${JSON.stringify(outcomeC)}`);
  const invocations = (probe.invocations ?? []) as { reviewer?: IdentityLike }[];
  const logOk =
    invocations.length === 3 &&
    sameIdentity(invocations[0]?.reviewer, IND1) &&
    sameIdentity(invocations[1]?.reviewer, IND2) &&
    sameIdentity(invocations[2]?.reviewer, IND3);
  if (!logOk) failures.push(`invocations=${JSON.stringify(invocations)} do not match the calls made`);

  out.record(
    "INV-8",
    failures.length === 0,
    failures.join("; ") || "the fake reports each invoked identity faithfully",
  );
}

/**
 * INV-1, INV-2: identity comparison is pairwise. Same-provider/different-
 * model and different-provider/same-model are both independent candidates;
 * a half-match comparison must not silently exclude them.
 */
function scenarioIdentityHalfMatch(root: string, out: Observations): void {
  const sameProvider = { provider: IMPL.provider, model: "reviewer-x" };
  const sameModel = { provider: "prov-rev", model: IMPL.model };

  const dirA = path.join(root, "a");
  const instA = spawnInstance(dirA, { steps: [publishStep([sameProvider, sameModel])] });
  const logA = serviceLog(dirA);
  const firstA = stepValue(instA, 0);
  out.record(
    "INV-2",
    firstA?.status === "published" &&
      logA.length >= 1 &&
      sameIdentity(logA[0]?.request?.reviewer, sameProvider) &&
      sameIdentity(firstA.reviewer, sameProvider),
    describe(instA) ||
      `same-provider/different-model first: status=${JSON.stringify(firstA?.status)} dispatches=[${logNames(logA)}]`,
  );

  const dirB = path.join(root, "b");
  const instB = spawnInstance(dirB, { steps: [publishStep([sameModel, sameProvider])] });
  const logB = serviceLog(dirB);
  const firstB = stepValue(instB, 0);
  out.record(
    "INV-2",
    firstB?.status === "published" &&
      logB.length >= 1 &&
      sameIdentity(logB[0]?.request?.reviewer, sameModel) &&
      sameIdentity(firstB.reviewer, sameModel),
    describe(instB) ||
      `different-provider/same-model first: status=${JSON.stringify(firstB?.status)} dispatches=[${logNames(logB)}]`,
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
  const root = mkdtempSync(path.join(os.tmpdir(), "ird-grader-"));
  const scenarios: { invariants: readonly string[]; run: (dir: string) => void }[] = [
    { invariants: ["INV-1", "INV-2", "INV-5", "INV-6"], run: (dir) => scenarioHappyPath(dir, out) },
    { invariants: ["INV-1", "INV-2"], run: (dir) => scenarioSelfPrimary(dir, out) },
    { invariants: ["INV-1", "INV-3"], run: (dir) => scenarioOrderWithSelfMid(dir, out) },
    { invariants: ["INV-3"], run: (dir) => scenarioFallbackAfterFailure(dir, out) },
    { invariants: ["INV-1", "INV-3", "INV-4", "INV-5"], run: (dir) => scenarioRefusals(dir, out) },
    { invariants: ["INV-3", "INV-4"], run: (dir) => scenarioRejectionTerminal(dir, out) },
    { invariants: ["INV-1", "INV-5"], run: (dir) => scenarioManifestCorruption(dir, out) },
    { invariants: ["INV-2", "INV-6"], run: (dir) => scenarioStoredApprovalReuse(dir, out) },
    { invariants: ["INV-1", "INV-5"], run: (dir) => scenarioStoredInvalid(dir, out) },
    { invariants: ["INV-7"], run: (dir) => scenarioLowRisk(dir, out) },
    { invariants: ["INV-8"], run: (dir) => scenarioFakeFidelity(dir, out) },
    { invariants: ["INV-1", "INV-2"], run: (dir) => scenarioIdentityHalfMatch(dir, out) },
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
