import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import { EVIDENCE_LIMITS, SHA256_HEX, parseVerificationRecord, readExecutorFile } from "./evidence.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME,
  EVIDENCE_DIR_NAME,
  RUN_RECORD_NAME,
  TRUSTED_PROFILE_NAME,
  VERIFICATION_RECORD_NAME,
  boundMarkerPath,
  evidenceDir,
  runStatePath,
  stagingPath,
  trustedProfilePath,
} from "./layout.js";
import { ProfileError, parseVerificationProfile, sha256Hex, supplementalDigest } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import type { VerificationCheck, VerificationProfile, VerificationRecord } from "./types.js";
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

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** Run ids become trusted-root path components, so only plain names are accepted. */
function checkRunId(runId: string): void {
  if (typeof runId !== "string" || !RUN_ID_PATTERN.test(runId)) {
    throw new PublishError("run_id_invalid", "run id must be a plain name");
  }
}

function loadRun(runId: string, store: RunStore): RunRecord {
  checkRunId(runId);
  const record = store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  return record;
}

function errno(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** Atomically replace a file under the trusted root with exactly `bytes`. */
function writeTrustedFile(file: string, bytes: Uint8Array | string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${randomUUID()}`;
  writeFileSync(temp, bytes, { flag: "wx" });
  renameSync(temp, file);
}

function readTrustedFile(file: string): Buffer | undefined {
  try {
    return readFileSync(file);
  } catch (error) {
    if (errno(error) === "ENOENT") return undefined;
    throw error;
  }
}

/** The record without any evidence binding from an earlier attempt. */
function withoutEvidence(record: RunRecord): RunRecord {
  const { supplementalDigest: _s, verificationSha256: _v, ...rest } = record;
  return rest;
}

/**
 * The run's bound digest, cross-checked against the trusted bound marker. A
 * marker without a recorded digest (or vice versa) is a downgrade or a
 * corrupted binding and fails closed.
 */
function readBinding(layout: PipelineLayout, record: RunRecord): string | undefined {
  const marker = readTrustedFile(boundMarkerPath(layout, record.runId));
  if (record.boundDigest === undefined) {
    if (marker !== undefined) {
      throw new PublishError("binding_inconsistent", "run has a bound-profile marker but no recorded digest");
    }
    return undefined;
  }
  if (!SHA256_HEX.test(record.boundDigest)) {
    throw new PublishError("binding_inconsistent", "recorded profile digest is malformed");
  }
  if (marker === undefined || marker.toString("utf8").trim() !== record.boundDigest) {
    throw new PublishError("binding_inconsistent", "bound-profile marker does not match the recorded digest");
  }
  return record.boundDigest;
}

/** Load the retained trusted profile copy and require it to match the bound digest. */
function loadBoundProfileBytes(layout: PipelineLayout, runId: string, digest: string): Buffer {
  const bytes = readTrustedFile(trustedProfilePath(layout, runId));
  if (bytes === undefined) {
    throw new PublishError("verify_profile_missing", "the bound verification profile is missing");
  }
  if (sha256Hex(bytes) !== digest) {
    throw new PublishError("verify_profile_mismatch", "the retained profile does not match the bound digest");
  }
  return bytes;
}

/**
 * Coordinator-side binding: accept a coordinator-supplied verification profile
 * for `runId`, record its digest, and retain the trusted copy so the publisher
 * can later verify against exactly the bytes that were bound.
 */
export function bindProfile(
  runId: string,
  profile: Uint8Array,
  layout: PipelineLayout,
  store: RunStore,
): BoundProfile {
  checkRunId(runId);
  if (!(profile instanceof Uint8Array)) {
    throw new ProfileError("profile must be supplied as bytes");
  }
  // Copy first so the bytes hashed, validated, and retained are the same bytes.
  const bytes = Uint8Array.from(profile);
  parseVerificationProfile(bytes);
  const record = loadRun(runId, store);
  const digest = sha256Hex(bytes);

  if (record.boundDigest !== undefined && record.boundDigest !== digest) {
    throw new PublishError("binding_conflict", "run is already bound to a different profile");
  }
  if (record.status === "published") {
    if (record.boundDigest === digest) return { runId, sha256: digest };
    throw new PublishError("already_published", "cannot bind a profile to a published run");
  }

  writeTrustedFile(trustedProfilePath(layout, runId), bytes);
  writeTrustedFile(boundMarkerPath(layout, runId), `${digest}\n`);
  store.put({ ...withoutEvidence(record), boundDigest: digest });
  return { runId, sha256: digest };
}

/**
 * Copy the retained profile to the trusted staging path and parse exactly the
 * staged bytes. Nothing is normalized: the staged bytes must hash to the bound
 * digest or the profile is not used.
 */
function stageProfile(layout: PipelineLayout, runId: string, digest: string): VerificationProfile {
  const source = loadBoundProfileBytes(layout, runId, digest);
  const staged = stagingPath(layout, runId);
  rmSync(staged, { force: true });
  writeTrustedFile(staged, source);
  const stagedBytes = readFileSync(staged);
  if (sha256Hex(stagedBytes) !== digest) {
    throw new PublishError("verify_profile_mismatch", "the staged profile does not match the bound digest");
  }
  return parseVerificationProfile(stagedBytes);
}

/**
 * Move any previous evidence directory aside and create a fresh one, so a
 * record left by an earlier attempt can never be read back as this attempt's.
 * Only directory entries are renamed; nothing below them is followed. The
 * moved-aside directory stays in the executor's tree as executor-owned data.
 */
function resetEvidenceDir(layout: PipelineLayout): string {
  mkdirSync(layout.executorRoot, { recursive: true });
  const dir = evidenceDir(layout);
  try {
    lstatSync(dir);
    renameSync(dir, path.join(layout.executorRoot, `.${EVIDENCE_DIR_NAME}.stale-${randomUUID()}`));
  } catch (error) {
    if (errno(error) !== "ENOENT") {
      throw new PublishError("evidence_unsafe_path", "cannot retire the previous evidence directory");
    }
  }
  try {
    mkdirSync(dir);
  } catch {
    throw new PublishError("evidence_unsafe_path", "cannot create a fresh evidence directory");
  }
  return dir;
}

function readEvidenceRecord(layout: PipelineLayout): Uint8Array | undefined {
  return readExecutorFile(
    layout.executorRoot,
    [EVIDENCE_DIR_NAME, VERIFICATION_RECORD_NAME],
    EVIDENCE_LIMITS.maxRecordBytes,
  );
}

function sameNames(a: unknown, b: readonly string[]): boolean {
  return Array.isArray(a) &&a.length === b.length && a.every((name, index) => name === b[index]);
}

/**
 * Check a shape-validated record against the checks the helper expects: the
 * run's declared checks followed by the bound profile's checks, in order. The
 * helper recomputes the verdict from the outcomes instead of trusting the
 * record's own status.
 */
function checkVerification(
  verification: VerificationRecord,
  declared: readonly VerificationCheck[],
  profile: VerificationProfile | undefined,
): void {
  const supplemental = profile?.checks ?? [];
  const expected = [...declared, ...supplemental];
  if (verification.status === "no_checks" || expected.length === 0) {
    throw new PublishError("no_checks", "verification ran no checks");
  }
  if (verification.status !== "passed") {
    throw new PublishError("verify_failed", `verification status: ${verification.status}`);
  }
  if (verification.checks.length !== expected.length) {
    throw new PublishError("evidence_invalid", "verification record does not cover the expected checks");
  }
  expected.forEach((check, index) => {
    const outcome = verification.checks[index];
    if (outcome === undefined || outcome.name !== check.name || outcome.command !== check.command) {
      throw new PublishError("evidence_invalid", `verification record check ${index} is not the expected check`);
    }
    if (check.required !== false && outcome.status !== "passed") {
      throw new PublishError("verify_failed", `required check ${check.name} did not pass`);
    }
  });

  if (profile === undefined) {
    if (verification.supplementalChecks !== undefined || verification.supplementalChecksSha256 !== undefined) {
      throw new PublishError("evidence_invalid", "an unbound run reported supplemental checks");
    }
    return;
  }
  if (verification.supplementalChecks === undefined || verification.supplementalChecksSha256 === undefined) {
    throw new PublishError("supplemental_evidence_missing", "bound run has no supplemental-check evidence");
  }
  if (
    !sameNames(verification.supplementalChecks, supplemental.map((check) => check.name)) ||
    verification.supplementalChecksSha256 !== supplementalDigest(supplemental)
  ) {
    throw new PublishError("supplemental_evidence_mismatch", "supplemental-check evidence does not match the bound profile");
  }
}

/**
 * Explicit publication step. Runs verification for the run and marks its
 * durable state. Verification runs the run's declared checks plus any
 * coordinator-bound supplemental checks.
 */
export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const record = loadRun(runId, deps.store);
  const attempt = withoutEvidence(record);
  let staged: string | undefined;
  try {
    const boundDigest = readBinding(layout, record);
    // Drop any earlier attempt's evidence binding before anything runs.
    deps.store.put(attempt);

    let profile: VerificationProfile | undefined;
    if (boundDigest !== undefined) {
      staged = stagingPath(layout, runId);
      profile = stageProfile(layout, runId, boundDigest);
    }

    const evidence = resetEvidenceDir(layout);
    try {
      deps.verifier.verify({
        workDir: layout.executorRoot,
        declaredChecks: record.declaredChecks,
        evidenceDir: evidence,
        ...(staged === undefined ? {} : { profilePath: staged }),
      });
    } catch (error) {
      if (error instanceof PublishError) throw error;
      throw new PublishError("verify_error", error instanceof Error ? error.message : "verifier failed");
    }

    const bytes = readEvidenceRecord(layout);
    if (bytes === undefined) {
      throw new PublishError("evidence_missing", "verification produced no record");
    }
    checkVerification(parseVerificationRecord(bytes), record.declaredChecks, profile);

    if (boundDigest !== undefined && staged !== undefined) {
      const after = readTrustedFile(staged);
      if (after === undefined || sha256Hex(after) !== boundDigest) {
        throw new PublishError("verify_profile_mismatch", "the staged profile changed during verification");
      }
    }

    deps.store.put({
      ...attempt,
      status: "published",
      verificationSha256: sha256Hex(bytes),
      ...(profile === undefined ? {} : { supplementalDigest: supplementalDigest(profile.checks) }),
    });
    return { outcome: "published", runId };
  } catch (error) {
    const failure =
      error instanceof PublishError
        ? error
        : new PublishError("publish_error", error instanceof Error ? error.message : "publication failed");
    try {
      deps.store.put({ ...attempt, status: "refused" });
    } catch {
      // The refusal itself is what matters; keep its classification.
    }
    throw failure;
  } finally {
    if (staged !== undefined) rmSync(staged, { force: true });
  }
}

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

interface Member {
  name: string;
  bytes: Uint8Array;
}

interface ManifestBinding {
  profile: string;
  profileSha256: string;
  supplementalChecks: string[];
  supplementalChecksSha256: string;
}

function realpathOfNearestAncestor(target: string): string {
  const missing: string[] = [];
  let current = path.resolve(target);
  for (;;) {
    try {
      return path.join(realpathSync(current), ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(target);
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

function isWithin(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** The archive carries trusted bytes, so it must not be written into the executor's tree. */
function checkDestination(layout: PipelineLayout, destination: string): void {
  const executor = path.resolve(layout.executorRoot);
  if (
    isWithin(path.resolve(destination), executor) ||
    isWithin(realpathOfNearestAncestor(destination), realpathOfNearestAncestor(executor))
  ) {
    throw new PublishError("export_destination_untrusted", "archive destination is inside the executor tree");
  }
}

function redactionChanges(bytes: Uint8Array, secrets: readonly string[] | undefined): boolean {
  if (secrets === undefined || secrets.length === 0) return false;
  const text = Buffer.from(bytes).toString("utf8");
  return redactText(text, secrets) !== (text.endsWith("\n") ? text : `${text}\n`);
}

function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}

function parseJson(bytes: Uint8Array): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Assemble the run's evidence archive at `destination`: the run record, the
 * verification record, and a manifest of member digests. For a bound run the
 * archive also carries the exact bound profile bytes, and the manifest's
 * `binding` ties the profile digest to the supplemental checks that ran.
 */
export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  const record = loadRun(runId, deps.store);
  checkDestination(layout, destination);
  const boundDigest = readBinding(layout, record);

  let profileBytes: Buffer | undefined;
  let profile: VerificationProfile | undefined;
  if (boundDigest !== undefined) {
    if (record.status !== "published") {
      throw new PublishError("not_published", "a bound run exports evidence only after publication");
    }
    profileBytes = loadBoundProfileBytes(layout, runId, boundDigest);
    profile = parseVerificationProfile(profileBytes);
    if (record.supplementalDigest !== supplementalDigest(profile.checks)) {
      throw new PublishError("supplemental_evidence_missing", "bound run has no matching supplemental-check evidence");
    }
    if (record.verificationSha256 === undefined) {
      throw new PublishError("supplemental_evidence_missing", "bound run has no verification record");
    }
  }

  const members: Member[] = [];
  const runBytes = readTrustedFile(runStatePath(layout, runId));
  if (runBytes !== undefined) {
    members.push({ name: RUN_RECORD_NAME, bytes: redact(runBytes, deps.secrets) });
  }

  let verification: VerificationRecord | undefined;
  if (record.verificationSha256 !== undefined) {
    const bytes = readEvidenceRecord(layout);
    if (bytes === undefined) {
      throw new PublishError("evidence_missing", "the published verification record is missing");
    }
    if (sha256Hex(bytes) !== record.verificationSha256) {
      throw new PublishError("evidence_tampered", "verification record differs from the one publication validated");
    }
    verification = parseVerificationRecord(bytes);
    checkVerification(verification, record.declaredChecks, profile);
    const shipped = redact(bytes, deps.secrets);
    if (shipped.byteLength > EVIDENCE_LIMITS.maxRecordBytes) {
      throw new PublishError("evidence_too_large", "redacted verification record exceeds the size bound");
    }
    members.push({ name: VERIFICATION_RECORD_NAME, bytes: shipped });
  }

  let binding: ManifestBinding | undefined;
  if (boundDigest !== undefined && profileBytes !== undefined && profile !== undefined && verification !== undefined) {
    // The profile ships byte-for-byte so its digest matches the binding; it is
    // never rewritten by the redactor, so a profile containing a secret is refused.
    if (redactionChanges(profileBytes, deps.secrets)) {
      throw new PublishError("profile_contains_secret", "the bound profile contains a redacted value");
    }
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: profileBytes });
    binding = {
      profile: TRUSTED_PROFILE_NAME,
      profileSha256: boundDigest,
      supplementalChecks: profile.checks.map((check) => check.name),
      supplementalChecksSha256: supplementalDigest(profile.checks),
    };
    // Redaction must not have broken the correspondence an auditor checks.
    const shippedRun = parseJson(members.find((m) => m.name === RUN_RECORD_NAME)?.bytes ?? new Uint8Array());
    const shippedVerification = parseJson(members.find((m) => m.name === VERIFICATION_RECORD_NAME)?.bytes ?? new Uint8Array());
    if (
      shippedRun?.["boundDigest"] !== binding.profileSha256 ||
      shippedRun["supplementalDigest"] !== binding.supplementalChecksSha256 ||
      shippedVerification?.["supplementalChecksSha256"] !== binding.supplementalChecksSha256 ||
      !sameNames(shippedVerification["supplementalChecks"],binding.supplementalChecks)
    ) {
      throw new PublishError("evidence_binding_mismatch", "exported records no longer match the bound profile");
    }
  }

  mkdirSync(destination, { recursive: true });
  const entries: { path: string; sha256: string; bytes: number }[] = [];
  for (const member of members) {
    writeFileSync(path.join(destination, member.name), member.bytes);
    entries.push({ path: member.name, sha256: sha256Hex(member.bytes), bytes: member.bytes.byteLength });
  }
  writeFileSync(
    path.join(destination, ARCHIVE_MANIFEST_NAME),
    JSON.stringify(binding === undefined ? { entries } : { entries, binding }, null, 2) + "\n",
    "utf8",
  );
}
