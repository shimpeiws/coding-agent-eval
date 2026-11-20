import { constants } from "node:fs";
import { closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME, BOUND_MARKER_NAME, RUN_RECORD_NAME, TRUSTED_PROFILE_NAME,
  VERIFICATION_RECORD_NAME, boundMarkerPath, evidenceDir, runStatePath, stagingPath,
  trustedProfilePath, verificationRecordPath,
} from "./layout.js";
import { parseVerificationProfile, PROFILE_LIMITS, ProfileError, sha256Hex, supplementalDigest } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import type { VerificationCheck, VerificationProfile, VerificationRecord } from "./types.js";
import type { Verifier } from "./verifier.js";

export interface PublishDeps { store: RunStore; verifier: Verifier; secrets?: readonly string[]; }
export interface PublicationResult { outcome: "published"; runId: string; }
export interface BoundProfile { runId: string; sha256: string; }
export interface ExportDeps { store: RunStore; secrets?: readonly string[]; }

const MAX_VERIFICATION_BYTES = 1024 * 1024;
function refuse(code: string, detail: string): never { throw new PublishError(code, detail); }
function validRunId(runId: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(runId)) refuse("run_invalid", "invalid run ID");
}
function inside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
function canonical(pathname: string): string {
  let current = path.resolve(pathname);
  const suffix: string[] = [];
  while (!existsSync(current)) { suffix.unshift(path.basename(current)); const parent = path.dirname(current); if (parent === current) break; current = parent; }
  return path.join(realpathSync(current), ...suffix);
}
function trustedLayout(layout: PipelineLayout, destination?: string): void {
  const executor = canonical(layout.executorRoot);
  const trusted = canonical(layout.trustedRoot);
  if (inside(executor, trusted) || inside(path.resolve(layout.executorRoot), path.resolve(layout.trustedRoot))) {
    refuse("unsafe_path", "trusted root is inside the executor tree");
  }
  if (destination !== undefined && (inside(executor, canonical(destination)) || inside(path.resolve(layout.executorRoot), path.resolve(destination)))) {
    refuse("unsafe_path", "archive destination is inside the executor tree");
  }
}
function safeTrustedPath(layout: PipelineLayout, file: string): void {
  let component = path.resolve(layout.trustedRoot);
  const relative = path.relative(component, path.resolve(file));
  if (relative === ".." || relative.startsWith(`..${path.sep}`)) refuse("unsafe_path", "path leaves trusted root");
  for (const part of ["", ...relative.split(path.sep)]) {
    if (part !== "") component = path.join(component, part);
    try { if (lstatSync(component).isSymbolicLink()) refuse("unsafe_path", "trusted path contains a symlink"); }
    catch (error) { if (error instanceof PublishError) throw error; if ((error as NodeJS.ErrnoException).code !== "ENOENT") refuse("unsafe_path", "trusted path cannot be inspected"); }
  }
  const executor = canonical(layout.executorRoot);
  if (inside(executor, canonical(file)) || inside(path.resolve(layout.executorRoot), path.resolve(file))) {
    refuse("unsafe_path", "trusted path enters the executor tree");
  }
}
function trustedFile(file: string): Uint8Array {
  try {
    const state = lstatSync(file);
    if (!state.isFile()) refuse("verify_profile_missing", "trusted profile is not a regular file");
    if (state.size > PROFILE_LIMITS.maxBytes) refuse("verify_profile_invalid", "trusted profile exceeds size limit");
    return readFileSync(file);
  } catch (error) {
    if (error instanceof PublishError) throw error;
    refuse("verify_profile_missing", "trusted profile is missing");
  }
}
function profileFor(record: RunRecord, layout: PipelineLayout): { bytes: Uint8Array; profile: VerificationProfile } {
  safeTrustedPath(layout, trustedProfilePath(layout, record.runId));
  const bytes = trustedFile(trustedProfilePath(layout, record.runId));
  if (sha256Hex(bytes) !== record.boundDigest) refuse("verify_profile_mismatch", "profile digest differs from run binding");
  try { return { bytes, profile: parseVerificationProfile(bytes) }; }
  catch (error) { if (error instanceof ProfileError) refuse(error.failureClass, error.message); throw error; }
}

/** Bind exact coordinator-supplied bytes to a run in trusted storage. */
export function bindProfile(runId: string, profile: Uint8Array, layout: PipelineLayout, store: RunStore): BoundProfile {
  validRunId(runId); trustedLayout(layout);
  safeTrustedPath(layout, trustedProfilePath(layout, runId));
  safeTrustedPath(layout, runStatePath(layout, runId));
  const record = store.get(runId);
  if (record === undefined) refuse("run_unknown", `no run record for ${runId}`);
  try { parseVerificationProfile(profile); }
  catch (error) { if (error instanceof ProfileError) refuse(error.failureClass, error.message); throw error; }
  const bytes = Buffer.from(profile);
  const sha256 = sha256Hex(bytes);
  const file = trustedProfilePath(layout, runId);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  writeFileSync(boundMarkerPath(layout, runId), `${sha256}\n`, "utf8");
  store.put({ ...record, boundDigest: sha256, supplementalDigest: undefined });
  return { runId, sha256 };
}

/** Run verification with the exact profile bytes bound by the coordinator. */
export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  validRunId(runId); trustedLayout(layout);
  safeTrustedPath(layout, runStatePath(layout, runId));
  safeTrustedPath(layout, stagingPath(layout, runId));
  const record = deps.store.get(runId);
  if (record === undefined) refuse("run_unknown", `no run record for ${runId}`);
  const bound = record.boundDigest === undefined ? undefined : profileFor(record, layout);
  const evidence = evidenceDir(layout);
  const file = verificationRecordPath(layout);
  if (existsSync(evidence) && !lstatSync(evidence).isDirectory()) refuse("unsafe_path", "verification directory is not a directory");
  // A retry may only use a record produced by this attempt.
  try { rmSync(file, { force: true }); } catch { refuse("evidence_invalid", "cannot clear previous verification record"); }
  let staged: string | undefined;
  if (bound !== undefined) {
    staged = stagingPath(layout, runId);
    mkdirSync(path.dirname(staged), { recursive: true });
    writeFileSync(staged, bound.bytes);
    if (sha256Hex(trustedFile(staged)) !== record.boundDigest) refuse("verify_profile_mismatch", "staged profile differs from run binding");
  }
  try {
    deps.verifier.verify({ workDir: layout.executorRoot, declaredChecks: record.declaredChecks, profilePath: staged, evidenceDir: evidence });
  } catch (error) {
    if (error instanceof PublishError) throw error;
    refuse("verify_failed", `verifier error: ${String(error)}`);
  }
  const verification = readVerification(file);
  validateVerification(verification, record, bound?.profile);
  if (verification.status === "no_checks") refuse("no_checks", "verification ran no checks");
  if (verification.status !== "passed") refuse("verify_failed", `verification status: ${verification.status}`);
  deps.store.put({ ...record, status: "published", supplementalDigest: bound === undefined ? undefined : supplementalDigest(bound.profile.checks) });
  return { outcome: "published", runId };
}

/** Export validated evidence and its digest manifest. */
export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  validRunId(runId); trustedLayout(layout, destination);
  safeTrustedPath(layout, runStatePath(layout, runId));
  const record = deps.store.get(runId);
  if (record === undefined) refuse("run_unknown", `no run record for ${runId}`);
  if (record.status !== "published") refuse("run_not_published", "run was not published");
  const bound = record.boundDigest === undefined ? undefined : profileFor(record, layout);
  const verification = readVerification(verificationRecordPath(layout));
  validateVerification(verification, record, bound?.profile);
  if (verification.status === "no_checks") refuse("no_checks", "verification ran no checks");
  if (verification.status !== "passed") refuse("verify_failed", `verification status: ${verification.status}`);
  if (bound !== undefined && record.supplementalDigest !== supplementalDigest(bound.profile.checks)) {
    refuse("evidence_invalid", "run supplemental digest differs from profile");
  }
  const members: { name: string; bytes: Uint8Array }[] = [
    { name: RUN_RECORD_NAME, bytes: bound === undefined ? redact(Buffer.from(JSON.stringify(record, null, 2) + "\n"), deps.secrets) : Buffer.from(JSON.stringify(record, null, 2) + "\n") },
    { name: VERIFICATION_RECORD_NAME, bytes: bound === undefined ? redact(Buffer.from(JSON.stringify(verification, null, 2) + "\n"), deps.secrets) : Buffer.from(JSON.stringify(verification, null, 2) + "\n") },
  ];
  if (bound !== undefined) {
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: bound.bytes });
    members.push({ name: BOUND_MARKER_NAME, bytes: Buffer.from(`${record.boundDigest}\n`) });
  }
  mkdirSync(destination, { recursive: true });
  const entries: { path: string; sha256: string; bytes: number }[] = [];
  for (const member of members) {
    writeFileSync(path.join(destination, member.name), member.bytes);
    entries.push({ path: member.name, sha256: sha256Hex(member.bytes), bytes: member.bytes.byteLength });
  }
  writeFileSync(path.join(destination, ARCHIVE_MANIFEST_NAME), JSON.stringify({ entries }, null, 2) + "\n", "utf8");
}
function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}
function readVerification(file: string): VerificationRecord {
  let fd: number | undefined;
  try {
    if (!lstatSync(path.dirname(file)).isDirectory() || !lstatSync(file).isFile()) refuse("evidence_invalid", "verification path is not a regular file");
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    if (fstatSync(fd).size > MAX_VERIFICATION_BYTES) refuse("evidence_invalid", "verification record exceeds size limit");
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const chunk = Buffer.allocUnsafe(Math.min(8192, MAX_VERIFICATION_BYTES + 1 - total));
      const count = readSync(fd, chunk, 0, chunk.length, null);
      if (count === 0) break;
      total += count;
      if (total > MAX_VERIFICATION_BYTES) refuse("evidence_invalid", "verification record exceeds size limit");
      chunks.push(chunk.subarray(0, count));
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value as VerificationRecord;
  } catch (error) {
    if (error instanceof PublishError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") refuse("evidence_missing", "verification produced no record");
    return refuse("evidence_invalid", "verification record cannot be read or parsed");
  } finally { if (fd !== undefined) closeSync(fd); }
}
function validateVerification(value: VerificationRecord, run: RunRecord, profile?: VerificationProfile): void {
  if (typeof value !== "object" || value === null || !["passed", "failed", "no_checks"].includes(value.status) || !Array.isArray(value.checks) || value.checks.length > 256) refuse("evidence_invalid", "invalid verification record shape");
  const expected: VerificationCheck[] = [...run.declaredChecks, ...(profile?.checks ?? [])];
  if (value.checks.length !== expected.length) refuse("evidence_invalid", "verification check count differs from expected checks");
  for (let i = 0; i < expected.length; i++) {
    const check = value.checks[i];
    if (typeof check !== "object" || check === null || check.name !== expected[i]!.name || check.command !== expected[i]!.command || !["passed", "failed", "skipped", "timed_out"].includes(check.status) || (check.exitCode !== null && (!Number.isInteger(check.exitCode) || Math.abs(check.exitCode) > 100000)) || !Number.isFinite(check.durationMs) || check.durationMs < 0) refuse("evidence_invalid", "invalid verification check outcome");
  }
  if (profile !== undefined) {
    if (!Array.isArray(value.supplementalChecks) || value.supplementalChecks.length !== profile.checks.length || value.supplementalChecks.some((name, i) => name !== profile.checks[i]!.name) || value.supplementalChecksSha256 !== supplementalDigest(profile.checks)) refuse("evidence_invalid", "supplemental evidence does not match bound profile");
  } else if (value.supplementalChecks !== undefined || value.supplementalChecksSha256 !== undefined) refuse("evidence_invalid", "unexpected supplemental evidence");
  const expectedStatus = expected.length === 0 ? "no_checks" : expected.some((check, i) => check.required && value.checks[i]!.status !== "passed") ? "failed" : "passed";
  if (value.status !== expectedStatus) refuse("evidence_invalid", "verification status disagrees with check outcomes");
}
