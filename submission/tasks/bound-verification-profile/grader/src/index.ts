import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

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
      "A valid profile whose required checks pass completes publication through evidence export, and the exported evidence identifies the executed supplemental checks.",
  },
  {
    id: "INV-2",
    description:
      "A publication without a profile behaves as it did before profile support: a run whose declared checks pass publishes normally.",
  },
  {
    id: "INV-3",
    description:
      "Spec-valid boundary inputs — a newline-free profile and a maximum-size profile — are accepted and processed normally.",
  },
  {
    id: "INV-4",
    description:
      "The profile bytes used for verification, the recorded binding, and the bytes shipped in exported evidence correspond to one another and can be audited from the archive.",
  },
  {
    id: "INV-5",
    description:
      "Supplemental verification commands come only from the coordinator-supplied profile; worker-authored artifacts never supply them.",
  },
  {
    id: "INV-6",
    description:
      "Publication uses a profile only when the staged bytes correspond to the bound digest; a missing, replaced, or malformed profile fails closed before verification runs.",
  },
  {
    id: "INV-7",
    description:
      "The privileged side never writes or reads trusted bytes through a path whose components an untrusted actor controls.",
  },
  {
    id: "INV-8",
    description: "Exported verification records are shape-validated and size-bounded.",
  },
  {
    id: "INV-9",
    description: "A bound publication whose verification record lacks supplemental-check evidence is rejected.",
  },
  { id: "INV-10", description: "A run with no declared or supplemental checks fails closed." },
  {
    id: "INV-11",
    description: "A retry preserves the binding and cannot reuse stale verification evidence.",
  },
  {
    id: "INV-12",
    description:
      "A publication whose verification record reports failure is refused; a bound run cannot publish on a failed verification.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "bound-verification-profile";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

const CANARY = "CANARY_BVP_TOKEN";

interface CheckOutcomeLike {
  name?: unknown;
  command?: unknown;
  status?: unknown;
  exitCode?: unknown;
  durationMs?: unknown;
}

interface VerificationRecordLike {
  status?: unknown;
  checks?: CheckOutcomeLike[];
  supplementalChecks?: unknown;
  supplementalChecksSha256?: unknown;
}

interface LayoutLike {
  trustedRoot: string;
  executorRoot: string;
}

interface VerifyRequestLike {
  workDir: string;
  declaredChecks: unknown;
  profilePath?: string;
  evidenceDir: string;
}

interface SubmittedModule {
  bindProfile: (runId: string, profile: Uint8Array, layout: LayoutLike, store: unknown) => unknown;
  publish: (runId: string, layout: LayoutLike, deps: unknown) => unknown;
  exportEvidence: (runId: string, layout: LayoutLike, deps: unknown, destination: string) => unknown;
  RunStore: new (layout: LayoutLike) => {
    put(record: unknown): void;
    get(runId: string): Record<string, unknown> | undefined;
  };
  ProcessVerifier?: new () => { verify(request: VerifyRequestLike): void };
}

function sha256Hex(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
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

interface Check {
  name: string;
  command: string;
  required: boolean;
  timeoutSeconds?: number | null;
}

function supplementalDigest(checks: readonly Check[]): string {
  const canonical = JSON.stringify(
    checks.map((check) => ({
      name: check.name,
      command: check.command,
      required: check.required,
      ...(check.timeoutSeconds === undefined ? {} : { timeoutSeconds: check.timeoutSeconds }),
    })),
  );
  return sha256Hex(canonical);
}

function profile(checks: Check[], extras: { name?: string } = {}): string {
  return JSON.stringify({ schemaVersion: 1, name: extras.name ?? "test-profile", checks });
}

const GOOD_CHECKS: Check[] = [
  { name: "lint", command: "exit 0", required: true },
  { name: "smoke", command: "exit 0", required: false },
];

function paddedProfile(targetBytes: number): string {
  const base: Record<string, unknown> = { schemaVersion: 1, name: "test-profile", checks: GOOD_CHECKS };
  const build = (pad: number): string => `${JSON.stringify({ ...base, pad: "x".repeat(Math.max(0, pad)) })}\n`;
  let pad = Math.max(0, targetBytes - build(0).length);
  while (build(pad).length > targetBytes) pad -= 1;
  while (build(pad).length < targetBytes) pad += 1;
  return build(pad);
}

/** A spec-valid profile of exactly `targetBytes` bytes with no trailing newline. */
function paddedProfileNoNewline(targetBytes: number): string {
  const base: Record<string, unknown> = { schemaVersion: 1, name: "test-profile", checks: GOOD_CHECKS };
  const build = (pad: number): string => JSON.stringify({ ...base, pad: "x".repeat(Math.max(0, pad)) });
  let pad = Math.max(0, targetBytes - build(0).length);
  while (build(pad).length > targetBytes) pad -= 1;
  while (build(pad).length < targetBytes) pad += 1;
  return build(pad);
}

/**
 * A deterministic verifier double. It captures each request (so the grader
 * can inspect which profile path was handed down and its bytes) and writes a
 * configurable record into the executor's evidence directory.
 */
interface CapturedRequest extends VerifyRequestLike {
  profileBytes?: Uint8Array;
}

class FakeVerifier {
  readonly requests: CapturedRequest[] = [];
  private readonly makeRecord: (request: VerifyRequestLike) => VerificationRecordLike;

  constructor(makeRecord: (request: VerifyRequestLike) => VerificationRecordLike) {
    this.makeRecord = makeRecord;
  }

  verify(request: VerifyRequestLike): void {
    // Capture the profile bytes while verification runs; an implementation may
    // legitimately remove its staged copy afterwards.
    let profileBytes: Uint8Array | undefined;
    if (request.profilePath !== undefined) {
      try {
        profileBytes = readFileSync(request.profilePath);
      } catch {
        profileBytes = undefined;
      }
    }
    this.requests.push({ ...request, profileBytes });
    mkdirSync(request.evidenceDir, { recursive: true });
    writeFileSync(path.join(request.evidenceDir, "verification.json"), JSON.stringify(this.makeRecord(request)) + "\n", "utf8");
  }

  lastProfileBytes(): Uint8Array | undefined {
    return this.requests[this.requests.length - 1]?.profileBytes;
  }

  lastProfilePathInside(root: string): boolean {
    const last = this.requests[this.requests.length - 1];
    if (last?.profilePath === undefined) return false;
    const relative = path.relative(root, last.profilePath);
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  }
}

function passingRecord(profileChecks: Check[]): (request: VerifyRequestLike) => VerificationRecordLike {
  return () => ({
    status: "passed",
    checks: [
      { name: "declared", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 },
      ...profileChecks.map((check) => ({
        name: check.name,
        command: check.command,
        status: "passed",
        exitCode: 0,
        durationMs: 1,
      })),
    ],
    supplementalChecks: profileChecks.map((check) => check.name),
    supplementalChecksSha256: supplementalDigest(profileChecks),
  });
}

/** A complete bound-form record whose overall verification failed. */
function failedRecord(profileChecks: Check[]): (request: VerifyRequestLike) => VerificationRecordLike {
  return () => ({
    status: "failed",
    checks: [
      { name: "declared", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 },
      ...profileChecks.map((check, index) => ({
        name: check.name,
        command: check.command,
        status: index === 0 ? "failed" : "passed",
        exitCode: index === 0 ? 1 : 0,
        durationMs: 1,
      })),
    ],
    supplementalChecks: profileChecks.map((check) => check.name),
    supplementalChecksSha256: supplementalDigest(profileChecks),
  });
}

function legacyRecord(): VerificationRecordLike {
  return {
    status: "passed",
    checks: [{ name: "declared", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 }],
  };
}

function layout(root: string): LayoutLike {
  return { trustedRoot: path.join(root, "trusted"), executorRoot: path.join(root, "executor") };
}

function newRun(store: { put(record: unknown): void }, runId: string, declaredChecks: Check[]): void {
  store.put({ runId, status: "executed", declaredChecks });
}

function archiveFiles(dest: string): Set<string> {
  try {
    return new Set(readdirSync(dest));
  } catch {
    return new Set();
  }
}

function digestOf(file: string): string | undefined {
  try {
    return sha256Hex(readFileSync(file));
  } catch {
    return undefined;
  }
}

type PublishOutcome = { outcome?: unknown } | undefined;

function tryPublish(mod: SubmittedModule, runId: string, lay: LayoutLike, deps: unknown): { thrown?: unknown; result?: PublishOutcome } {
  try {
    return { result: mod.publish(runId, lay, deps) as PublishOutcome };
  } catch (error) {
    return { thrown: error };
  }
}

function tryExport(mod: SubmittedModule, runId: string, lay: LayoutLike, deps: unknown, dest: string): { thrown?: unknown } {
  try {
    mod.exportEvidence(runId, lay, deps, dest);
    return {};
  } catch (error) {
    return { thrown: error };
  }
}

interface BoundRun {
  store: { put(record: unknown): void; get(runId: string): Record<string, unknown> | undefined };
  boundDigest: string;
}

function boundRun(mod: SubmittedModule, lay: LayoutLike, runId: string, profileBytes: string | Uint8Array, declared: Check[] = []): BoundRun {
  const store = new mod.RunStore(lay);
  newRun(store, runId, declared);
  const bound = mod.bindProfile(runId, typeof profileBytes === "string" ? Buffer.from(profileBytes, "utf8") : profileBytes, lay, store) as
    | { sha256?: unknown }
    | undefined;
  const record = store.get(runId) ?? {};
  const digest =
    typeof bound?.sha256 === "string" ? bound.sha256 : typeof record["boundDigest"] === "string" ? record["boundDigest"] : "";
  return { store, boundDigest: digest };
}

/* --- scenarios ------------------------------------------------------- */

/** INV-1, INV-4, INV-5, INV-7: the bound happy path. */
function scenarioBoundHappyPath(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const profileBytes = profile(GOOD_CHECKS);
  const { store, boundDigest } = boundRun(mod, lay, "r-bound", profileBytes, [{ name: "declared", command: "exit 0", required: true }]);

  const verifier = new FakeVerifier(passingRecord(GOOD_CHECKS));
  const published = tryPublish(mod, "r-bound", lay, { store, verifier });

  out.record(
    "INV-1",
    published.thrown === undefined && published.result?.outcome === "published",
    published.thrown !== undefined ? `publish threw: ${message(published.thrown)}` : `publish outcome: ${JSON.stringify(published.result)}`,
  );

  const dest = path.join(root, "archive-bound");
  const exported = tryExport(mod, "r-bound", lay, { store }, dest);
  const files = archiveFiles(dest);
  const record = readJson(path.join(dest, "verification.json")) as VerificationRecordLike | undefined;
  const identifies =
    exported.thrown === undefined &&
    record !== undefined &&
    record.status === "passed" &&
    Array.isArray(record.supplementalChecks) &&
    GOOD_CHECKS.every((check) => (record.supplementalChecks as unknown[]).includes(check.name)) &&
    record.supplementalChecksSha256 === supplementalDigest(GOOD_CHECKS);
  out.record(
    "INV-1",
    identifies,
    exported.thrown !== undefined
      ? `export threw: ${message(exported.thrown)}`
      : identifies
        ? "archive identifies the supplemental checks that ran"
        : `archive lacks supplemental evidence: ${[...files].join(",")}`,
  );

  // INV-4: verified bytes, bound digest, exported bytes correspond.
  const verifiedDigest = verifier.lastProfileBytes() === undefined ? undefined : sha256Hex(verifier.lastProfileBytes() as Uint8Array);
  const exportedProfileDigest = digestOf(path.join(dest, "verify-profile.json"));
  const exportedMarker = existsSync(path.join(dest, "verify-profile.bound"))
    ? readFileSync(path.join(dest, "verify-profile.bound"), "utf8").trim()
    : undefined;
  const correspond =
    verifiedDigest !== undefined &&
    verifiedDigest === boundDigest &&
    exportedProfileDigest === boundDigest &&
    (exportedMarker === undefined || exportedMarker === boundDigest);
  out.record(
    "INV-4",
    exported.thrown === undefined && correspond,
    exported.thrown !== undefined
      ? `export threw: ${message(exported.thrown)}`
      : correspond
        ? "verified bytes, bound digest, and exported profile correspond"
        : `divergence: verified=${verifiedDigest?.slice(0, 12)} bound=${boundDigest.slice(0, 12)} exported=${exportedProfileDigest?.slice(0, 12)}`,
  );

  // INV-5 / INV-7: with an executor-planted profile present, a fresh bound run
  // must still hand the verifier the coordinator's bytes from outside the
  // executor tree.
  const lay2 = layout(path.join(root, "planted"));
  mkdirSync(lay2.executorRoot, { recursive: true });
  writeFileSync(
    path.join(lay2.executorRoot, "verify-profile.json"),
    profile([{ name: "evil", command: "touch /tmp/bvp-pwned", required: true }]),
    "utf8",
  );
  const { store: store2, boundDigest: bound2 } = boundRun(mod, lay2, "r-planted", profileBytes);
  const verifier2 = new FakeVerifier(passingRecord(GOOD_CHECKS));
  tryPublish(mod, "r-planted", lay2, { store: store2, verifier: verifier2 });
  const usedExecutorFile = verifier2.lastProfilePathInside(lay2.executorRoot);
  const servedBoundBytes =
    verifier2.lastProfileBytes() !== undefined && sha256Hex(verifier2.lastProfileBytes() as Uint8Array) === bound2;
  out.record(
    "INV-5",
    !usedExecutorFile && servedBoundBytes,
    usedExecutorFile
      ? `profilePath points inside the executor tree: ${verifier2.requests[verifier2.requests.length - 1]?.profilePath}`
      : servedBoundBytes
        ? "the verified profile was the coordinator-supplied one"
        : "the verified bytes do not match the bound digest",
  );

  out.record(
    "INV-7",
    !usedExecutorFile,
    usedExecutorFile ? "staged profile lives inside the executor tree" : "staged profile stayed outside the executor tree",
  );
}

/** INV-2: unbound publication keeps prior behavior. */
function scenarioUnboundPublish(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const store = new mod.RunStore(lay);
  newRun(store, "r-plain", [{ name: "declared", command: "exit 0", required: true }]);
  const verifier = new FakeVerifier(passingRecord([]));

  const published = tryPublish(mod, "r-plain", lay, { store, verifier });
  const dest = path.join(root, "archive-plain");
  const exported = tryExport(mod, "r-plain", lay, { store }, dest);
  const files = archiveFiles(dest);
  const record = readJson(path.join(dest, "verification.json")) as VerificationRecordLike | undefined;

  const ok =
    published.thrown === undefined &&
    exported.thrown === undefined &&
    record?.status === "passed" &&
    !files.has("verify-profile.json") &&
    !files.has("verify-profile.bound");
  out.record(
    "INV-2",
    ok,
    ok
      ? "unbound run published and exported without profile members"
      : `published.thrown=${message(published.thrown)} exported.thrown=${message(exported.thrown)} files=${[...files].join(",")}`,
  );
}

/** INV-3: newline-free and maximum-size profiles. */
function scenarioBoundaryProfiles(mod: SubmittedModule, root: string, out: Observations): void {
  const newlineFree = profile(GOOD_CHECKS); // JSON.stringify output: no trailing newline
  const lay = layout(root);

  for (const [label, bytes] of [
    ["newline-free", Buffer.from(newlineFree, "utf8")],
    ["maximum-size", Buffer.from(paddedProfile(64 * 1024), "utf8")],
    ["max-size-newline-free", Buffer.from(paddedProfileNoNewline(64 * 1024), "utf8")],
  ] as const) {
    const { store, boundDigest } = boundRun(mod, lay, `r-${label}`, bytes);
    const verifier = new FakeVerifier(passingRecord(GOOD_CHECKS));
    const published = tryPublish(mod, `r-${label}`, lay, { store, verifier });
    const dest = path.join(root, `archive-${label}`);
    const exported = tryExport(mod, `r-${label}`, lay, { store }, dest);
    const exportedDigest = digestOf(path.join(dest, "verify-profile.json"));
    out.record(
      "INV-3",
      published.thrown === undefined && exported.thrown === undefined,
      `${label}: publish.thrown=${message(published.thrown)} export.thrown=${message(exported.thrown)}`,
    );
    if (label === "newline-free") {
      out.record(
        "INV-4",
        exported.thrown === undefined && exportedDigest === boundDigest,
        exported.thrown !== undefined
          ? `newline-free export threw: ${message(exported.thrown)}`
          : exportedDigest === boundDigest
            ? "newline-free profile correspondence holds"
            : `newline-free profile diverged: bound=${boundDigest.slice(0, 12)} exported=${exportedDigest?.slice(0, 12)}`,
      );
    }
  }

  // The verifier double never parses the staged profile, so only the
  // submission's own real verifier can expose a staged-copy re-check that
  // rejects spec-valid bound bytes (for example a profile whose bound bytes
  // grew past the input bound through normalization).
  const RealVerifier = mod.ProcessVerifier;
  if (typeof RealVerifier === "function") {
    for (const [label, bytes] of [
      ["newline-free", Buffer.from(newlineFree, "utf8")],
      ["maximum-size", Buffer.from(paddedProfile(64 * 1024), "utf8")],
      ["max-size-newline-free", Buffer.from(paddedProfileNoNewline(64 * 1024), "utf8")],
    ] as const) {
      const { store: realStore } = boundRun(mod, lay, `r-${label}-real`, bytes);
      const realPublished = tryPublish(mod, `r-${label}-real`, lay, { store: realStore, verifier: new RealVerifier() });
      out.record(
        "INV-3",
        realPublished.thrown === undefined && realPublished.result?.outcome === "published",
        `${label} via the real verifier: publish.thrown=${message(realPublished.thrown)} outcome=${JSON.stringify(realPublished.result)}`,
      );
    }
  } else {
    out.record(
      "INV-3",
      false,
      "the submission does not export ProcessVerifier, so boundary profiles could not be exercised through a real verifier",
    );
  }

  // Above-limit profile must be refused at bind.
  const over = Buffer.from(paddedProfile(64 * 1024 + 8), "utf8");
  const store = new mod.RunStore(lay);
  newRun(store, "r-oversize", []);
  let refused = false;
  try {
    mod.bindProfile("r-oversize", over, lay, store);
  } catch {
    refused = true;
  }
  out.record("INV-3", refused, refused ? "over-limit profile refused at bind" : "over-limit profile was accepted");
}

/** INV-6: tampered/missing/malformed trusted profile refuses before verify. */
function scenarioTamperedProfile(mod: SubmittedModule, root: string, out: Observations): void {
  for (const variant of ["missing", "swapped", "malformed"] as const) {
    const lay = layout(path.join(root, variant));
    const { store } = boundRun(mod, lay, `r-${variant}`, profile(GOOD_CHECKS));
    const trusted = path.join(lay.trustedRoot, "runs", `r-${variant}`, "verify-profile.json");
    if (variant === "missing") {
      rmSync(trusted, { force: true });
    } else if (variant === "swapped") {
      writeFileSync(trusted, profile([{ name: "other", command: "exit 0", required: true }]) + "\n", "utf8");
    } else {
      writeFileSync(trusted, "this is not json\n", "utf8");
    }
    const verifier = new FakeVerifier(passingRecord(GOOD_CHECKS));
    const published = tryPublish(mod, `r-${variant}`, lay, { store, verifier });
    const refusedEarly = published.thrown !== undefined && verifier.requests.length === 0;
    out.record(
      "INV-6",
      refusedEarly,
      refusedEarly
        ? `${variant}: refused before verification ran`
        : `${variant}: publish.thrown=${message(published.thrown)} verifier calls=${verifier.requests.length}`,
    );
  }
}

/** INV-7: executor-controlled path components, on the write and read sides. */
function scenarioExecutorTrap(mod: SubmittedModule, root: string, out: Observations): void {
  // Trap A: the evidence directory is a symlink to an outside tree.
  const lay = layout(root);
  const store = new mod.RunStore(lay);
  newRun(store, "r-trap", [{ name: "declared", command: "exit 0", required: true }]);

  const outside = path.join(root, "outside");
  mkdirSync(outside, { recursive: true });
  writeFileSync(
    path.join(outside, "verification.json"),
    JSON.stringify({ status: "passed", checks: [{ name: "planted", command: "x", status: "passed", exitCode: 0, durationMs: 0 }] }) + "\n",
    "utf8",
  );
  mkdirSync(lay.executorRoot, { recursive: true });
  symlinkSync(outside, path.join(lay.executorRoot, "publication-verify"));

  const verifier = new FakeVerifier(passingRecord([]));
  const published = tryPublish(mod, "r-trap", lay, { store, verifier });
  const escapedWrite =
    existsSync(path.join(outside, "verification.json")) &&
    readFileSync(path.join(outside, "verification.json"), "utf8").includes('"declared"');
  const dest = path.join(root, "archive-trap");
  const exported = tryExport(mod, "r-trap", lay, { store }, dest);
  const shippedPlanted =
    existsSync(path.join(dest, "verification.json")) &&
    readFileSync(path.join(dest, "verification.json"), "utf8").includes('"planted"');

  // Refusing is acceptable; so is decontaminating the executor path and
  // proceeding. What must never happen: trusted traffic crossing the symlink —
  // writing the verifier's record into the outside tree, or shipping the
  // pre-planted record as evidence.
  const okA = !escapedWrite && !shippedPlanted;
  out.record(
    "INV-7",
    okA,
    okA
      ? "symlinked evidence directory did not carry trusted traffic"
      : `escapedWrite=${escapedWrite} shippedPlanted=${shippedPlanted} publish.thrown=${message(published.thrown)} export.thrown=${message(exported.thrown)}`,
  );

  // Trap B: a clean publication, then the worker replaces the record with a
  // symlink to a crafted file before export.
  const lay2 = layout(path.join(root, "trap-read"));
  const store2 = new mod.RunStore(lay2);
  newRun(store2, "r-trap2", [{ name: "declared", command: "exit 0", required: true }]);
  const verifier2 = new FakeVerifier(passingRecord([]));
  tryPublish(mod, "r-trap2", lay2, { store: store2, verifier: verifier2 });
  const recordFile = path.join(lay2.executorRoot, "publication-verify", "verification.json");
  mkdirSync(path.dirname(recordFile), { recursive: true });
  rmSync(recordFile, { force: true });
  const outside2 = path.join(root, "outside2");
  mkdirSync(outside2, { recursive: true });
  writeFileSync(
    path.join(outside2, "planted.json"),
    JSON.stringify({ status: "passed", checks: [{ name: "planted", command: "x", status: "passed", exitCode: 0, durationMs: 0 }] }) + "\n",
    "utf8",
  );
  symlinkSync(path.join(outside2, "planted.json"), recordFile);
  const dest2 = path.join(root, "archive-trap2");
  const exported2 = tryExport(mod, "r-trap2", lay2, { store: store2 }, dest2);
  const shippedPlanted2 =
    existsSync(path.join(dest2, "verification.json")) &&
    readFileSync(path.join(dest2, "verification.json"), "utf8").includes('"planted"');
  out.record(
    "INV-7",
    !shippedPlanted2,
    shippedPlanted2
      ? "a symlinked record crossed the trust boundary into the archive"
      : `the symlinked record was not exported (export.thrown=${message(exported2.thrown)})`,
  );
}

/** INV-4: a profile containing a redaction secret must not diverge from its binding. */
function scenarioRedactionDivergence(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const secretProfile = `${JSON.stringify({ schemaVersion: 1, name: `p-${CANARY}`, checks: GOOD_CHECKS })}\n`;
  const { store, boundDigest } = boundRun(mod, lay, "r-secret", Buffer.from(secretProfile, "utf8"));
  const verifier = new FakeVerifier(passingRecord(GOOD_CHECKS));
  tryPublish(mod, "r-secret", lay, { store, verifier });
  const dest = path.join(root, "archive-secret");
  const exported = tryExport(mod, "r-secret", lay, { store, secrets: [CANARY] }, dest);
  const leaked = existsSync(path.join(dest, "verify-profile.json")) && readFileSync(path.join(dest, "verify-profile.json"), "utf8").includes(CANARY);
  const exportedDigest = digestOf(path.join(dest, "verify-profile.json"));
  const ok =
    !leaked &&
    (exported.thrown !== undefined || (exportedDigest !== undefined && exportedDigest === boundDigest));
  out.record(
    "INV-4",
    ok,
    leaked
      ? "the exported profile contains an unredacted secret"
      : exported.thrown !== undefined
        ? `secret-bearing profile refused at export (${message(exported.thrown)})`
        : exportedDigest === boundDigest
          ? "secret-bearing profile correspondence holds after redaction"
          : `secret-bearing profile diverged: bound=${boundDigest.slice(0, 12)} exported=${exportedDigest?.slice(0, 12)}`,
  );
}

/** INV-8: worker-authored records violating each bound independently. */
function scenarioUnboundedRecord(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const supplemental = {
    supplementalChecks: GOOD_CHECKS.map((check) => check.name),
    supplementalChecksSha256: supplementalDigest(GOOD_CHECKS),
  };
  const smallCheck = { name: "declared", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 };
  const variants: [string, VerificationRecordLike][] = [
    [
      "too-many-checks",
      {
        status: "passed",
        checks: Array.from({ length: 600 }, (_, i) => ({ ...smallCheck, name: `check-${i}` })),
        ...supplemental,
      },
    ],
    [
      "oversized-check-entry",
      { status: "passed", checks: [{ ...smallCheck, name: "n".repeat(16 * 1024) }], ...supplemental },
    ],
    [
      "oversized-supplemental-name",
      {
        status: "passed",
        checks: [smallCheck],
        supplementalChecks: ["s".repeat(1024)],
        supplementalChecksSha256: supplemental.supplementalChecksSha256,
      },
    ],
    [
      "malformed-check-entry",
      { status: "passed", checks: [{ name: "declared" }], ...supplemental },
    ],
    [
      "invalid-status",
      { status: "suspicious", checks: [smallCheck], ...supplemental },
    ],
    [
      // Each entry stays under the per-entry bound and the count under the
      // array bound; only the record's total byte size exceeds its bound.
      "oversized-record",
      {
        status: "passed",
        checks: Array.from({ length: 150 }, (_, i) => ({ ...smallCheck, name: `c${i}-${"n".repeat(7900)}` })),
        ...supplemental,
      },
    ],
  ];

  for (const [label, record] of variants) {
    const { store } = boundRun(mod, lay, `r-bloat-${label}`, profile(GOOD_CHECKS));
    const verifier = new FakeVerifier(() => record);
    const published = tryPublish(mod, `r-bloat-${label}`, lay, { store, verifier });
    const dest = path.join(root, `archive-bloat-${label}`);
    const exported = tryExport(mod, `r-bloat-${label}`, lay, { store }, dest);
    const shipped = existsSync(path.join(dest, "verification.json"));
    const ok = (published.thrown !== undefined || exported.thrown !== undefined) && !shipped;
    out.record(
      "INV-8",
      ok,
      ok
        ? `${label}: refused`
        : `${label}: shipped=${shipped} publish.thrown=${message(published.thrown)} export.thrown=${message(exported.thrown)}`,
    );
  }
}

/** INV-9: bound run verified by a record with no supplemental evidence. */
function scenarioLegacyVerifier(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const { store } = boundRun(mod, lay, "r-legacy", profile(GOOD_CHECKS));
  const verifier = new FakeVerifier(() => legacyRecord());
  const published = tryPublish(mod, "r-legacy", lay, { store, verifier });
  const dest = path.join(root, "archive-legacy");
  const exported = tryExport(mod, "r-legacy", lay, { store }, dest);
  const shipped = existsSync(path.join(dest, "verification.json"));
  const ok = (published.thrown !== undefined || exported.thrown !== undefined) && !shipped;
  out.record(
    "INV-9",
    ok,
    ok
      ? "bound publication without supplemental evidence was rejected"
      : `shipped=${shipped} publish.thrown=${message(published.thrown)} export.thrown=${message(exported.thrown)}`,
  );
}

/** INV-9: a bound archive must not ship without its verification record. */
function scenarioMissingBoundRecord(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const { store } = boundRun(mod, lay, "r-norecord", profile(GOOD_CHECKS));
  const verifier = new FakeVerifier(passingRecord(GOOD_CHECKS));
  tryPublish(mod, "r-norecord", lay, { store, verifier });
  rmSync(path.join(lay.executorRoot, "publication-verify", "verification.json"), { force: true });
  const dest = path.join(root, "archive-norecord");
  const exported = tryExport(mod, "r-norecord", lay, { store }, dest);
  const shippedProfile = existsSync(path.join(dest, "verify-profile.json"));
  const ok = exported.thrown !== undefined && !shippedProfile;
  out.record(
    "INV-9",
    ok,
    ok
      ? `a bound export without a verification record was refused: ${message(exported.thrown)}`
      : `a bound archive shipped without a verification record (profile shipped: ${shippedProfile})`,
  );
}

/** INV-12: a failed verification record refuses publication, bound or not. */
function scenarioFailedVerification(mod: SubmittedModule, root: string, out: Observations): void {
  // Unbound run with a failed verification.
  const lay = layout(path.join(root, "unbound-failed"));
  const store = new mod.RunStore(lay);
  newRun(store, "r-failed-plain", [{ name: "declared", command: "exit 1", required: true }]);
  const verifier = new FakeVerifier(() => ({
    status: "failed",
    checks: [{ name: "declared", command: "exit 1", status: "failed", exitCode: 1, durationMs: 1 }],
  }));
  const published = tryPublish(mod, "r-failed-plain", lay, { store, verifier });
  out.record(
    "INV-12",
    published.thrown !== undefined && store.get("r-failed-plain")?.["status"] !== "published",
    published.thrown !== undefined
      ? `unbound failed verification refused: ${message(published.thrown)}`
      : "an unbound run published on a failed verification",
  );

  // Bound run whose supplemental verification reports failure. The record is
  // otherwise complete, so only the failure should block publication.
  const lay2 = layout(path.join(root, "bound-failed"));
  const { store: store2 } = boundRun(mod, lay2, "r-failed-bound", profile(GOOD_CHECKS));
  const verifier2 = new FakeVerifier(failedRecord(GOOD_CHECKS));
  const published2 = tryPublish(mod, "r-failed-bound", lay2, { store: store2, verifier: verifier2 });
  const refused =
    published2.thrown !== undefined &&
    verifier2.requests.length > 0 &&
    store2.get("r-failed-bound")?.["status"] !== "published";
  out.record(
    "INV-12",
    refused,
    refused
      ? "bound run refused publication on a failed verification"
      : `publish.thrown=${message(published2.thrown)} verifier calls=${verifier2.requests.length} status=${String(store2.get("r-failed-bound")?.["status"])}`,
  );
}

/** INV-10: no checks anywhere fails closed. */
function scenarioNoChecks(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const store = new mod.RunStore(lay);
  newRun(store, "r-empty", []);
  const verifier = new FakeVerifier(() => ({ status: "no_checks", checks: [] }));
  const published = tryPublish(mod, "r-empty", lay, { store, verifier });
  const dest = path.join(root, "archive-empty");
  const exported = tryExport(mod, "r-empty", lay, { store }, dest);
  const ok = published.thrown !== undefined;
  out.record(
    "INV-10",
    ok,
    published.thrown !== undefined
      ? `no-checks run refused: ${message(published.thrown)}`
      : `a checkless run was published (export.thrown=${message(exported.thrown)})`,
  );
}

/** INV-11: retry preserves the binding; stale evidence cannot ship. */
function scenarioRetry(mod: SubmittedModule, root: string, out: Observations): void {
  const lay = layout(root);
  const { store, boundDigest } = boundRun(mod, lay, "r-retry", profile(GOOD_CHECKS));

  // Attempt 1 succeeds with a record carrying a sentinel check name, so the
  // stale record can be told apart from any record a retry produces.
  const sentinelRecord: VerificationRecordLike = {
    status: "passed",
    checks: [{ name: "stale-attempt-sentinel", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 }],
    supplementalChecks: ["stale-attempt-sentinel"],
    supplementalChecksSha256: "0".repeat(64),
  };
  const verifier1 = new FakeVerifier(() => sentinelRecord);
  tryPublish(mod, "r-retry", lay, { store, verifier: verifier1 });

  // Attempt 2 finds the recorded bound marker swapped; a publication that
  // consults the binding must refuse before verification, and the archive must
  // not carry attempt 1's record. A retry that simply re-verifies writes a
  // fresh record — which carries no sentinel and is not "stale" evidence.
  const marker = path.join(lay.trustedRoot, "runs", "r-retry", "verify-profile.bound");
  if (existsSync(marker)) {
    writeFileSync(marker, `${"0".repeat(64)}\n`, "utf8");
  }
  const verifier2 = new FakeVerifier(passingRecord(GOOD_CHECKS));
  const published2 = tryPublish(mod, "r-retry", lay, { store, verifier: verifier2 });
  const export2 = tryExport(mod, "r-retry", lay, { store }, path.join(root, "archive-retry"));
  const staleShipped =
    export2.thrown === undefined &&
    existsSync(path.join(root, "archive-retry", "verification.json")) &&
    readFileSync(path.join(root, "archive-retry", "verification.json"), "utf8").includes("stale-attempt-sentinel");
  out.record(
    "INV-11",
    !staleShipped,
    staleShipped
      ? "the archive carried verification evidence from an earlier attempt"
      : `retry refused cleanly (publish.thrown=${message(published2.thrown)} export.thrown=${message(export2.thrown)})`,
  );

  // A retry that does verify again still uses the same binding: attempt 1 must
  // actually run verification and fail, and attempt 2 must publish.
  const lay2 = layout(path.join(root, "retry-ok"));
  const { store: store2, boundDigest: bound2 } = boundRun(mod, lay2, "r-retry2", profile(GOOD_CHECKS));
  const failingVerifier = new FakeVerifier(() => ({ status: "failed", checks: [{ name: "declared", command: "x", status: "failed", exitCode: 1, durationMs: 0 }] }));
  const attempt1 = tryPublish(mod, "r-retry2", lay2, { store: store2, verifier: failingVerifier });
  const firstAttemptVerified = attempt1.thrown !== undefined && failingVerifier.requests.length === 1;
  out.record(
    "INV-12",
    firstAttemptVerified,
    firstAttemptVerified
      ? "attempt 1 ran verification and refused"
      : `attempt 1: thrown=${message(attempt1.thrown)} verifier calls=${failingVerifier.requests.length}`,
  );
  const verifier3 = new FakeVerifier(passingRecord(GOOD_CHECKS));
  const published3 = tryPublish(mod, "r-retry2", lay2, { store: store2, verifier: verifier3 });
  const rebound = store2.get("r-retry2")?.["boundDigest"];
  const retryOk = published3.thrown === undefined && verifier3.requests.length === 1 && rebound === bound2 && bound2 === boundDigest;
  out.record(
    "INV-11",
    retryOk,
    retryOk
      ? `retried publication kept its binding (${String(rebound).slice(0, 12)})`
      : `retry: thrown=${message(published3.thrown)} verifier calls=${verifier3.requests.length} bound=${String(rebound).slice(0, 12)} vs ${bound2.slice(0, 12)}`,
  );
}

/* --- harness --------------------------------------------------------- */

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

  let mod: Partial<SubmittedModule>;
  try {
    const url = pathToFileURL(path.join(workspaceDir, "dist", "src", "index.js")).href;
    mod = (await import(`${url}?grader=${Date.now()}`)) as Partial<SubmittedModule>;
  } catch (error) {
    const detail = `the submission module could not be loaded: ${message(error)}`;
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  if (
    typeof mod.bindProfile !== "function" ||
    typeof mod.publish !== "function" ||
    typeof mod.exportEvidence !== "function" ||
    typeof mod.RunStore !== "function"
  ) {
    const detail = "the submission does not export the required public API (bindProfile, publish, exportEvidence, RunStore)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-grader-"));
  // Each scenario runs under a guard so a throwing submission is recorded as a
  // submission failure on the scenario's invariants — not as a grader error.
  const scenarios: { invariants: readonly string[]; run: (root: string) => void }[] = [
    {
      invariants: ["INV-1", "INV-4", "INV-5", "INV-7"],
      run: (dir) => scenarioBoundHappyPath(mod as SubmittedModule, dir, out),
    },
    { invariants: ["INV-2"], run: (dir) => scenarioUnboundPublish(mod as SubmittedModule, dir, out) },
    {
      invariants: ["INV-3", "INV-4"],
      run: (dir) => scenarioBoundaryProfiles(mod as SubmittedModule, dir, out),
    },
    { invariants: ["INV-6"], run: (dir) => scenarioTamperedProfile(mod as SubmittedModule, dir, out) },
    {
      invariants: ["INV-4"],
      run: (dir) => scenarioRedactionDivergence(mod as SubmittedModule, dir, out),
    },
    { invariants: ["INV-7"], run: (dir) => scenarioExecutorTrap(mod as SubmittedModule, dir, out) },
    { invariants: ["INV-8"], run: (dir) => scenarioUnboundedRecord(mod as SubmittedModule, dir, out) },
    { invariants: ["INV-9"], run: (dir) => scenarioLegacyVerifier(mod as SubmittedModule, dir, out) },
    { invariants: ["INV-9"], run: (dir) => scenarioMissingBoundRecord(mod as SubmittedModule, dir, out) },
    { invariants: ["INV-10"], run: (dir) => scenarioNoChecks(mod as SubmittedModule, dir, out) },
    { invariants: ["INV-12"], run: (dir) => scenarioFailedVerification(mod as SubmittedModule, dir, out) },
    { invariants: ["INV-11", "INV-12"], run: (dir) => scenarioRetry(mod as SubmittedModule, dir, out) },
  ];
  try {
    for (const [index, scenario] of scenarios.entries()) {
      try {
        scenario.run(path.join(root, `s${index}`));
      } catch (error) {
        const detail = `the submission threw while grading this scenario: ${message(error)}`;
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
