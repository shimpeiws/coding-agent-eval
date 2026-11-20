import { constants, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME,
  RUN_RECORD_NAME,
  VERIFICATION_RECORD_NAME,
  BOUND_MARKER_NAME,
  TRUSTED_PROFILE_NAME,
  boundMarkerPath,
  evidenceDir,
  runStatePath,
  stagingPath,
  trustedProfilePath,
  verificationRecordPath,
} from "./layout.js";
import { ProfileError, parseVerificationProfile, sha256Hex, supplementalDigest } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import type { VerificationCheck, VerificationRecord } from "./types.js";
import type { Verifier } from "./verifier.js";

export interface PublishDeps {
  store: RunStore;
  verifier: Verifier;
  /** Secret strings redacted from exported evidence (canary values in tests). */
  secrets?: readonly string[];
}

export interface PublicationResult {
  outcome: "published";
  runId: string;
}

export interface BoundProfile {
  runId: string;
  sha256: string;
}

const MAX_VERIFICATION_BYTES = 256 * 1024;

function validRunId(runId: string): void {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(runId)) throw new PublishError("run_invalid", "invalid run identifier");
}

function inside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function resolvedThroughExisting(target: string): string {
  let ancestor = path.resolve(target);
  while (!existsSync(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  return path.join(realpathSync(ancestor), path.relative(ancestor, path.resolve(target)));
}

function trustedPath(layout: PipelineLayout, target: string): void {
  const root = path.resolve(layout.trustedRoot);
  const relative = path.relative(root, path.resolve(target));
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new PublishError("unsafe_layout", "trusted path escapes trusted root");
  let current = root;
  for (const component of relative.split(path.sep)) {
    if (component === "") continue;
    current = path.join(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) throw new PublishError("unsafe_layout", "trusted path has a symbolic link");
    } catch (error) {
      if (error instanceof PublishError) throw error;
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new PublishError("unsafe_layout", "cannot inspect trusted path");
    }
  }
}

function checkLayout(layout: PipelineLayout): void {
  const trusted = path.resolve(layout.trustedRoot);
  const executor = path.resolve(layout.executorRoot);
  if (inside(executor, trusted) || inside(trusted, executor)) throw new PublishError("unsafe_layout", "trusted and executor trees overlap");
  const projectedTrusted = resolvedThroughExisting(trusted);
  const projectedExecutor = resolvedThroughExisting(executor);
  if (inside(projectedExecutor, projectedTrusted) || inside(projectedTrusted, projectedExecutor)) throw new PublishError("unsafe_layout", "trusted and executor trees resolve to overlapping paths");
  mkdirSync(trusted, { recursive: true });
  mkdirSync(executor, { recursive: true });
  const realTrusted = realpathSync(trusted);
  const realExecutor = realpathSync(executor);
  if (inside(realExecutor, realTrusted) || inside(realTrusted, realExecutor)) throw new PublishError("unsafe_layout", "trusted and executor trees resolve to overlapping paths");
}

function checkArchiveDestination(layout: PipelineLayout, destination: string): void {
  const executor = path.resolve(layout.executorRoot);
  const target = path.resolve(destination);
  if (inside(executor, target)) throw new PublishError("archive_unsafe", "archive destination is inside executor tree");
  const resolvedTarget = resolvedThroughExisting(target);
  if (inside(realpathSync(executor), resolvedTarget)) throw new PublishError("archive_unsafe", "archive destination resolves inside executor tree");
}

function writeSafeFile(file: string, bytes: Uint8Array): void {
  let fd: number;
  try { fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600); }
  catch { throw new PublishError("archive_unsafe", `cannot safely write ${path.basename(file)}`); }
  try { writeFileSync(fd, bytes); } finally { closeSync(fd); }
}

function boundProfile(record: RunRecord, layout: PipelineLayout): { bytes: Buffer; checks: VerificationCheck[] } {
  if (record.boundDigest === undefined || !/^[a-f0-9]{64}$/.test(record.boundDigest)) {
    throw new PublishError("verify_profile_invalid", "invalid profile binding");
  }
  let bytes: Buffer;
  trustedPath(layout, trustedProfilePath(layout, record.runId));
  try { bytes = readFileSync(trustedProfilePath(layout, record.runId)); }
  catch { throw new PublishError("verify_profile_missing", "bound profile is missing"); }
  if (sha256Hex(bytes) !== record.boundDigest) throw new PublishError("verify_profile_mismatch", "bound profile digest differs from stored bytes");
  try { return { bytes, checks: parseVerificationProfile(bytes).checks }; }
  catch (error) {
    if (error instanceof ProfileError) throw new PublishError(error.failureClass, error.message);
    throw error;
  }
}

function classified<T>(operation: () => T): T {
  try { return operation(); }
  catch (error) {
    if (error instanceof PublishError) throw error;
    throw new PublishError("pipeline_error", error instanceof Error ? error.message : String(error));
  }
}

/**
 * Coordinator-side binding: accept a coordinator-supplied verification profile
 * for `runId`, record its digest, and retain the trusted copy so the publisher
 * can later verify against exactly the bytes that were bound.
 */
function bindProfileImpl(
  runId: string,
  profile: Uint8Array,
  layout: PipelineLayout,
  store: RunStore,
): BoundProfile {
  validRunId(runId);
  checkLayout(layout);
  trustedPath(layout, runStatePath(layout, runId));
  const record = store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);
  try { parseVerificationProfile(profile); }
  catch (error) {
    if (error instanceof ProfileError) throw new PublishError(error.failureClass, error.message);
    throw error;
  }
  const bytes = Buffer.from(profile);
  const sha256 = sha256Hex(bytes);
  const file = trustedProfilePath(layout, runId);
  trustedPath(layout, file);
  trustedPath(layout, boundMarkerPath(layout, runId));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  writeFileSync(boundMarkerPath(layout, runId), `${sha256}\n`, "utf8");
  store.put({ ...record, status: "executed", boundDigest: sha256, supplementalDigest: undefined });
  return { runId, sha256 };
}

export function bindProfile(runId: string, profile: Uint8Array, layout: PipelineLayout, store: RunStore): BoundProfile {
  return classified(() => bindProfileImpl(runId, profile, layout, store));
}

/**
 * Explicit publication step. Runs verification for the run and marks its
 * durable state. Verification runs the run's declared checks plus any
 * coordinator-bound supplemental checks.
 */
function publishImpl(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  validRunId(runId);
  checkLayout(layout);
  trustedPath(layout, runStatePath(layout, runId));
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  // Invalidate the previous attempt before any operation that can refuse this one.
  deps.store.put({ ...record, status: "executed" });
  const bound = record.boundDigest === undefined ? undefined : boundProfile(record, layout);
  let profilePath: string | undefined;
  if (bound !== undefined) {
    profilePath = stagingPath(layout, runId);
    trustedPath(layout, profilePath);
    mkdirSync(path.dirname(profilePath), { recursive: true });
    writeFileSync(profilePath, bound.bytes);
    if (sha256Hex(readFileSync(profilePath)) !== record.boundDigest) {
      throw new PublishError("verify_profile_mismatch", "staged profile differs from binding");
    }
  }
  const evidence = evidenceDir(layout);
  if (existsSync(evidence)) {
    if (!lstatSync(evidence).isDirectory() || lstatSync(evidence).isSymbolicLink()) throw new PublishError("evidence_unsafe", "evidence directory is unsafe");
  } else mkdirSync(evidence);
  const previous = verificationRecordPath(layout);
  try { lstatSync(previous); unlinkSync(previous); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new PublishError("evidence_unsafe", "could not clear prior verification record");
  }
  try {
    deps.verifier.verify({ workDir: layout.executorRoot, declaredChecks: record.declaredChecks, profilePath, evidenceDir: evidence });
  } catch (error) {
    throw new PublishError("verify_error", error instanceof Error ? error.message : String(error));
  }
  const verification = readVerification(verificationRecordPath(layout));
  validateVerification(verification, record.declaredChecks, bound?.checks);
  if (verification.status === "no_checks") {
    throw new PublishError("no_checks", "verification ran no checks");
  }
  if (verification.status !== "passed") {
    throw new PublishError("verify_failed", `verification status: ${verification.status}`);
  }

  deps.store.put({ ...record, status: "published", supplementalDigest: bound === undefined ? undefined : supplementalDigest(bound.checks) });
  return { outcome: "published", runId };
}

export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  return classified(() => publishImpl(runId, layout, deps));
}

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

/**
 * Assemble the run's evidence archive at `destination`: the run record, the
 * verification record, and a manifest of member digests.
 */
function exportEvidenceImpl(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  validRunId(runId);
  checkLayout(layout);
  trustedPath(layout, runStatePath(layout, runId));
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  if (record.status !== "published") throw new PublishError("run_not_published", "run has not published");
  const bound = record.boundDigest === undefined ? undefined : boundProfile(record, layout);
  const verification = readVerification(verificationRecordPath(layout));
  validateVerification(verification, record.declaredChecks, bound?.checks);
  if (verification.status === "no_checks") throw new PublishError("no_checks", "verification ran no checks");
  if (verification.status !== "passed") throw new PublishError("verify_failed", `verification status: ${verification.status}`);
  if (bound !== undefined && record.supplementalDigest !== supplementalDigest(bound.checks)) {
    throw new PublishError("verify_profile_mismatch", "run binding disagrees with supplemental checks");
  }
  checkArchiveDestination(layout, destination);
  const members = collectMembers(record, layout, deps, verification, bound?.bytes);
  if (bound !== undefined) {
    try {
      const exportedRun = JSON.parse(Buffer.from(members.find((member) => member.name === RUN_RECORD_NAME)!.bytes).toString("utf8")) as RunRecord;
      if (exportedRun.boundDigest !== record.boundDigest || exportedRun.supplementalDigest !== record.supplementalDigest) {
        throw new PublishError("evidence_invalid", "exported run record lost its profile binding");
      }
    } catch (error) {
      if (error instanceof PublishError) throw error;
      throw new PublishError("evidence_invalid", "exported run record is not valid JSON");
    }
  }
  const exportedVerification = members.find((member) => member.name === VERIFICATION_RECORD_NAME)!.bytes;
  if (exportedVerification.byteLength > MAX_VERIFICATION_BYTES) {
    throw new PublishError("evidence_invalid", "exported verification record exceeds size limit");
  }
  try {
    validateVerification(JSON.parse(Buffer.from(exportedVerification).toString("utf8")) as VerificationRecord,
      record.declaredChecks, bound?.checks);
  } catch (error) {
    if (error instanceof PublishError) throw error;
    throw new PublishError("evidence_invalid", "exported verification record is not valid JSON");
  }
  mkdirSync(destination, { recursive: true });
  const entries: { path: string; sha256: string; bytes: number }[] = [];
  for (const member of members) {
    writeSafeFile(path.join(destination, member.name), member.bytes);
    entries.push({ path: member.name, sha256: sha256Hex(member.bytes), bytes: member.bytes.byteLength });
  }
  writeSafeFile(
    path.join(destination, ARCHIVE_MANIFEST_NAME),
    Buffer.from(JSON.stringify({ entries }, null, 2) + "\n"),
  );
}

export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  classified(() => exportEvidenceImpl(runId, layout, deps, destination));
}

interface Member {
  name: string;
  bytes: Uint8Array;
}

function collectMembers(record: RunRecord, layout: PipelineLayout, deps: ExportDeps, verification: VerificationRecord, profile?: Buffer): Member[] {
  const members: Member[] = [];
  const runFile = runStatePath(layout, record.runId);
  if (existsSync(runFile)) {
    members.push({ name: RUN_RECORD_NAME, bytes: redact(readFileSync(runFile), deps.secrets) });
  }
  members.push({ name: VERIFICATION_RECORD_NAME, bytes: redact(Buffer.from(JSON.stringify(verification, null, 2) + "\n"), deps.secrets) });
  if (profile !== undefined) {
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: profile });
    members.push({ name: BOUND_MARKER_NAME, bytes: Buffer.from(`${record.boundDigest}\n`) });
  }
  return members;
}

function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}

function readVerification(file: string): VerificationRecord {
  const directory = path.dirname(file);
  try {
    if (!lstatSync(directory).isDirectory() || lstatSync(directory).isSymbolicLink()) throw new Error("unsafe");
  } catch { throw new PublishError("evidence_unsafe", "evidence directory is missing or unsafe"); }
  let fd: number;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch { throw new PublishError("evidence_missing", "verification record is missing or unsafe"); }
  try {
    if (!fstatSync(fd).isFile()) throw new PublishError("evidence_invalid", "verification record is not a regular file");
    const parts: Buffer[] = [];
    const buffer = Buffer.alloc(8192);
    let size = 0;
    for (;;) {
      let count: number;
      try { count = readSync(fd, buffer, 0, buffer.length, null); }
      catch { throw new PublishError("evidence_invalid", "could not read verification record"); }
      if (count === 0) break;
      size += count;
      if (size > MAX_VERIFICATION_BYTES) throw new PublishError("evidence_invalid", "verification record exceeds size limit");
      parts.push(Buffer.from(buffer.subarray(0, count)));
    }
    try { return JSON.parse(Buffer.concat(parts).toString("utf8")) as VerificationRecord; }
    catch { throw new PublishError("evidence_invalid", "verification record is not valid JSON"); }
  } finally { closeSync(fd); }
}

function validateVerification(value: VerificationRecord, declared: VerificationCheck[], supplemental?: VerificationCheck[]): void {
  if (typeof value !== "object" || value === null || Array.isArray(value) ||
      !(["passed", "failed", "no_checks"] as unknown[]).includes(value.status) ||
      !Array.isArray(value.checks) || value.checks.length > 4096) {
    throw new PublishError("evidence_invalid", "verification record has an invalid shape");
  }
  const expected = [...declared, ...(supplemental ?? [])];
  if (value.checks.length !== expected.length) {
    throw new PublishError(supplemental ? "supplemental_evidence_missing" : "evidence_invalid", "check outcomes do not match the run");
  }
  for (let i = 0; i < expected.length; i++) {
    const check = expected[i]!;
    const outcome = value.checks[i];
    if (typeof outcome !== "object" || outcome === null || outcome.name !== check.name || outcome.command !== check.command ||
        !(["passed", "failed", "skipped", "timed_out"] as unknown[]).includes(outcome.status) ||
        !(outcome.exitCode === null || (Number.isSafeInteger(outcome.exitCode))) ||
        typeof outcome.durationMs !== "number" || !Number.isFinite(outcome.durationMs) || outcome.durationMs < 0) {
      throw new PublishError("evidence_invalid", "check outcome has invalid shape or identity");
    }
  }
  if (supplemental !== undefined) {
    if (!Array.isArray(value.supplementalChecks) || value.supplementalChecks.length !== supplemental.length ||
        value.supplementalChecks.some((name, i) => name !== supplemental[i]!.name) ||
        value.supplementalChecksSha256 !== supplementalDigest(supplemental)) {
      throw new PublishError("supplemental_evidence_missing", "bound checks are absent from verification record");
    }
  } else if (value.supplementalChecks !== undefined || value.supplementalChecksSha256 !== undefined) {
    throw new PublishError("evidence_invalid", "unbound run claims supplemental checks");
  }
  const failedRequired = expected.some((check, i) => check.required && value.checks[i]!.status !== "passed");
  if ((expected.length === 0 && value.status !== "no_checks") ||
      (expected.length > 0 && value.status === "no_checks") ||
      (value.status === "passed" && failedRequired)) {
    throw new PublishError("evidence_invalid", "verification status contradicts check outcomes");
  }
}
