import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import { MAX_VERIFICATION_RECORD_BYTES, parseVerificationRecord, readBoundedFile } from "./evidence.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME,
  RUN_RECORD_NAME,
  TRUSTED_PROFILE_NAME,
  VERIFICATION_RECORD_NAME,
  boundMarkerPath,
  runStatePath,
  runVerifyDir,
  stagingPath,
  trustedProfilePath,
  verificationSnapshotPath,
} from "./layout.js";
import { PROFILE_LIMITS, parseVerificationProfile, sha256Hex, supplementalDigest } from "./profile.js";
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
  const record = store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  // Copy first so later mutation of the caller's buffer cannot desynchronize
  // the validated bytes from the stored bytes.
  const bytes = Buffer.from(profile);
  parseVerificationProfile(bytes);
  const sha256 = sha256Hex(bytes);
  if (record.status === "published" && record.boundDigest !== sha256) {
    throw new PublishError("run_already_published", `${runId} was already published; binding is immutable`);
  }

  writeTrustedAtomic(trustedProfilePath(layout, runId), bytes);
  writeTrustedAtomic(boundMarkerPath(layout, runId), Buffer.from(`${sha256}\n`, "utf8"));
  if (record.boundDigest !== sha256) {
    const { supplementalDigest: _drop, ...rest } = record;
    store.put({ ...rest, boundDigest: sha256 });
  }
  return { runId, sha256 };
}

/**
 * Explicit publication step. Runs verification for the run and marks its
 * durable state. Verification runs the run's declared checks plus any
 * coordinator-bound supplemental checks.
 */
export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const loaded = deps.store.get(runId);
  if (loaded === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }

  // Invalidate evidence from any earlier attempt before doing anything else,
  // so a refused retry can never leave an earlier attempt's evidence in place.
  // The binding itself (boundDigest) is preserved.
  const { supplementalDigest: _s, verificationSha256: _v, ...base } = loaded;
  const record: RunRecord = base;
  rmSync(verificationSnapshotPath(layout, runId), { force: true });
  rmSync(runVerifyDir(layout, runId), { recursive: true, force: true });
  deps.store.put(record.status === "published" ? { ...record, status: "executed" } : record);

  try {
    return attemptPublication(record, layout, deps);
  } catch (error) {
    deps.store.put({ ...record, status: "refused" });
    throw error;
  }
}

function attemptPublication(record: RunRecord, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const { runId } = record;
  const bound = loadBinding(record, layout);

  const attemptDir = path.join(runVerifyDir(layout, runId), `attempt-${randomUUID()}`);
  mkdirSync(attemptDir, { recursive: true });
  // Checks run with the executor tree as their working directory.
  mkdirSync(layout.executorRoot, { recursive: true });
  let profilePath: string | undefined;
  if (bound !== undefined) {
    profilePath = stagingPath(layout, runId);
    writeTrustedAtomic(profilePath, bound.bytes);
    assertStagedProfile(profilePath, bound.sha256);
  }

  deps.verifier.verify({
    workDir: layout.executorRoot,
    declaredChecks: record.declaredChecks,
    ...(profilePath === undefined ? {} : { profilePath }),
    evidenceDir: attemptDir,
  });

  if (profilePath !== undefined && bound !== undefined) {
    // The profile the verifier read must still be exactly the bound bytes.
    assertStagedProfile(profilePath, bound.sha256);
  }

  const bytes = readBoundedFile(
    path.join(attemptDir, VERIFICATION_RECORD_NAME),
    MAX_VERIFICATION_RECORD_BYTES,
    "evidence_invalid",
  );
  if (bytes === undefined) {
    throw new PublishError("evidence_missing", "verification produced no record");
  }
  const verification = parseVerificationRecord(bytes);
  const supplemental = bound?.profile.checks ?? [];
  assertVerificationOutcome(verification, record.declaredChecks, supplemental);

  writeTrustedAtomic(verificationSnapshotPath(layout, runId), bytes);
  deps.store.put({
    ...record,
    status: "published",
    ...(bound === undefined ? {} : { supplementalDigest: supplementalDigest(supplemental) }),
    verificationSha256: sha256Hex(bytes),
  });
  return { outcome: "published", runId };
}

interface LoadedBinding {
  sha256: string;
  bytes: Buffer;
  profile: VerificationProfile;
}

/**
 * Resolve the run's binding from trusted state only. Returns undefined for an
 * unbound run; any inconsistency between the run record, the bound marker,
 * and the retained profile bytes fails closed.
 */
function loadBinding(record: RunRecord, layout: PipelineLayout): LoadedBinding | undefined {
  const { runId, boundDigest } = record;
  const marker = readBoundedFile(boundMarkerPath(layout, runId), 128, "verify_profile_binding_invalid");
  if (boundDigest === undefined) {
    if (marker !== undefined) {
      throw new PublishError("verify_profile_binding_lost", `${runId} has a bound marker but no recorded digest`);
    }
    return undefined;
  }
  if (!/^[0-9a-f]{64}$/.test(boundDigest)) {
    throw new PublishError("verify_profile_binding_invalid", "recorded profile digest is malformed");
  }
  if (marker === undefined || marker.toString("utf8").trim() !== boundDigest) {
    throw new PublishError("verify_profile_binding_invalid", "bound marker does not match the recorded digest");
  }
  const bytes = readBoundedFile(trustedProfilePath(layout, runId), PROFILE_LIMITS.maxBytes, "verify_profile_mismatch");
  if (bytes === undefined) {
    throw new PublishError("verify_profile_missing", `no bound profile retained for ${runId}`);
  }
  if (sha256Hex(bytes) !== boundDigest) {
    throw new PublishError("verify_profile_mismatch", "retained profile does not match the recorded digest");
  }
  return { sha256: boundDigest, bytes, profile: parseVerificationProfile(bytes) };
}

function assertStagedProfile(file: string, sha256: string): void {
  const staged = readBoundedFile(file, PROFILE_LIMITS.maxBytes, "verify_profile_mismatch");
  if (staged === undefined) {
    throw new PublishError("verify_profile_missing", "staged profile is missing");
  }
  if (sha256Hex(staged) !== sha256) {
    throw new PublishError("verify_profile_mismatch", "staged profile does not match the recorded digest");
  }
}

/**
 * Check that a verification record covers exactly the expected checks, carries
 * the expected supplemental binding, and actually passed.
 */
function assertVerificationOutcome(
  verification: VerificationRecord,
  declared: readonly VerificationCheck[],
  supplemental: readonly VerificationCheck[],
): void {
  const expected = [...declared, ...supplemental];
  if (verification.status === "no_checks" || expected.length === 0 || verification.checks.length === 0) {
    throw new PublishError("no_checks", "verification ran no checks");
  }

  if (supplemental.length === 0) {
    if (verification.supplementalChecks !== undefined || verification.supplementalChecksSha256 !== undefined) {
      throw new PublishError("evidence_mismatch", "unbound verification reports supplemental checks");
    }
  } else {
    const names = verification.supplementalChecks;
    if (names === undefined || verification.supplementalChecksSha256 === undefined) {
      throw new PublishError("evidence_unbound", "bound verification has no supplemental-check evidence");
    }
    if (
      verification.supplementalChecksSha256 !== supplementalDigest(supplemental) ||
      names.length !== supplemental.length ||
      names.some((name, index) => name !== supplemental[index]?.name)
    ) {
      throw new PublishError("evidence_mismatch", "supplemental-check evidence does not match the bound profile");
    }
  }

  if (verification.checks.length !== expected.length) {
    throw new PublishError("evidence_mismatch", "verification record does not cover the expected checks");
  }
  let requiredFailed = false;
  expected.forEach((check, index) => {
    const outcome = verification.checks[index];
    if (outcome === undefined || outcome.name !== check.name || outcome.command !== check.command) {
      throw new PublishError("evidence_mismatch", `verification outcome ${index} does not match check ${check.name}`);
    }
    if (check.required && outcome.status !== "passed") requiredFailed = true;
  });

  if (verification.status !== "passed" || requiredFailed) {
    throw new PublishError("verify_failed", `verification status: ${verification.status}`);
  }
}

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

/**
 * Assemble the run's evidence archive at `destination`: the run record, the
 * verification record, and a manifest of member digests. For a bound run the
 * archive also carries the exact bound profile bytes and a `binding` section
 * in the manifest so an auditor can check profile digest, supplemental digest,
 * and verification record against one another.
 */
export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }

  const verificationBytes = readSnapshot(record, layout);
  const members: Member[] = [];
  const runBytes = readBoundedFile(runStatePath(layout, runId), MAX_VERIFICATION_RECORD_BYTES, "evidence_invalid");
  if (runBytes !== undefined) {
    members.push({ name: RUN_RECORD_NAME, bytes: redact(runBytes, deps.secrets) });
  }
  if (verificationBytes !== undefined) {
    members.push({ name: VERIFICATION_RECORD_NAME, bytes: redact(verificationBytes, deps.secrets) });
  }

  let binding: Record<string, unknown> | undefined;
  if (record.boundDigest !== undefined) {
    const bound = exportBinding(record, layout, verificationBytes, deps.secrets);
    // Shipped verbatim: redaction would rewrite the bytes and break the
    // correspondence with the bound digest.
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: bound.bytes });
    binding = {
      profile: TRUSTED_PROFILE_NAME,
      profileSha256: record.boundDigest,
      supplementalChecks: bound.supplementalChecks,
      supplementalChecksSha256: record.supplementalDigest,
    };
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

interface Member {
  name: string;
  bytes: Uint8Array;
}

/** Read and re-validate the trusted verification snapshot for export. */
function readSnapshot(record: RunRecord, layout: PipelineLayout): Buffer | undefined {
  const bytes = readBoundedFile(
    verificationSnapshotPath(layout, record.runId),
    MAX_VERIFICATION_RECORD_BYTES,
    "evidence_invalid",
  );
  if (bytes === undefined) {
    if (record.boundDigest !== undefined || record.verificationSha256 !== undefined) {
      throw new PublishError("evidence_missing", `no verification record for ${record.runId}`);
    }
    return undefined;
  }
  if (record.verificationSha256 === undefined || sha256Hex(bytes) !== record.verificationSha256) {
    throw new PublishError("evidence_mismatch", "verification record does not match the published digest");
  }
  parseVerificationRecord(bytes);
  return bytes;
}

function exportBinding(
  record: RunRecord,
  layout: PipelineLayout,
  verificationBytes: Buffer | undefined,
  secrets: readonly string[] | undefined,
): { bytes: Buffer; supplementalChecks: string[] } {
  if (record.status !== "published") {
    throw new PublishError("run_not_published", `${record.runId} has no successful bound publication`);
  }
  if (verificationBytes === undefined) {
    throw new PublishError("evidence_missing", `no verification record for ${record.runId}`);
  }
  const verification = parseVerificationRecord(verificationBytes);
  if (
    verification.supplementalChecks === undefined ||
    verification.supplementalChecks.length === 0 ||
    verification.supplementalChecksSha256 === undefined ||
    record.supplementalDigest === undefined
  ) {
    throw new PublishError("evidence_unbound", "bound publication has no supplemental-check evidence");
  }
  if (verification.supplementalChecksSha256 !== record.supplementalDigest) {
    throw new PublishError("evidence_mismatch", "supplemental-check evidence does not match the binding");
  }

  const binding = loadBinding(record, layout);
  if (binding === undefined) {
    throw new PublishError("verify_profile_binding_invalid", "bound run has no binding");
  }
  if (supplementalDigest(binding.profile.checks) !== record.supplementalDigest) {
    throw new PublishError("evidence_mismatch", "bound profile does not match the recorded supplemental digest");
  }
  const text = binding.bytes.toString("utf8");
  if ((secrets ?? []).some((secret) => secret.length > 0 && text.includes(secret))) {
    throw new PublishError("evidence_secret_in_profile", "bound profile contains a redacted secret");
  }
  return { bytes: binding.bytes, supplementalChecks: verification.supplementalChecks };
}

function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}

/** Write a file under the trusted root by atomic replacement. */
function writeTrustedAtomic(file: string, bytes: Uint8Array): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temp, bytes, { flag: "wx" });
  renameSync(temp, file);
}
