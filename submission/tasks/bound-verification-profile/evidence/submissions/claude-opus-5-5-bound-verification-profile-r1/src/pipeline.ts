import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import { MAX_VERIFICATION_RECORD_BYTES, assessVerification, parseVerificationRecord } from "./evidence.js";
import type { ExpectedSupplemental } from "./evidence.js";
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
  trustedVerificationPath,
} from "./layout.js";
import { PROFILE_LIMITS, parseVerificationProfile, sha256Hex, supplementalDigest } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import {
  isWithin,
  readExecutorFile,
  readTrustedFile,
  removeTrustedFile,
  resetExecutorDir,
  resolveExisting,
  writeTrustedFile,
} from "./safe-fs.js";
import type { VerificationProfile, VerificationRecord } from "./types.js";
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

const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_RUN_RECORD_BYTES = 1024 * 1024;

/** Run ids become path components under the trusted root; refuse anything that could escape it. */
function checkRunId(runId: string): void {
  if (typeof runId !== "string" || !RUN_ID.test(runId) || runId.includes("..")) {
    throw new PublishError("run_id_invalid", "run id is not a safe identifier");
  }
}

/** The two trust domains must be disjoint, or executor writes could reach trusted state. */
function checkLayout(layout: PipelineLayout): void {
  const trusted = resolveExisting(layout.trustedRoot);
  const executor = resolveExisting(layout.executorRoot);
  if (isWithin(trusted, executor) || isWithin(executor, trusted)) {
    throw new PublishError("layout_invalid", "trusted and executor roots overlap");
  }
}

function loadRun(runId: string, layout: PipelineLayout, store: RunStore): RunRecord {
  checkRunId(runId);
  checkLayout(layout);
  const record = store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  if (record.boundDigest !== undefined && (typeof record.boundDigest !== "string" || !SHA256_HEX.test(record.boundDigest))) {
    throw new PublishError("verify_profile_mismatch", "recorded binding is malformed");
  }
  return record;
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
  const record = loadRun(runId, layout, store);
  if (record.status === "published") {
    throw new PublishError("run_already_published", `run ${runId} is already published`);
  }
  // Validates the byte bound and shape; throws ProfileError (verify_profile_invalid).
  parseVerificationProfile(profile);
  const bytes = Buffer.from(profile);
  const sha256 = sha256Hex(bytes);

  // The trusted copy is stored verbatim: no normalization, so its digest is the binding.
  writeTrustedFile(trustedProfilePath(layout, runId), bytes);
  writeTrustedFile(boundMarkerPath(layout, runId), `${sha256}\n`);
  removeTrustedFile(trustedVerificationPath(layout, runId));
  const { supplementalDigest: _stale, ...rest } = record;
  store.put({ ...rest, boundDigest: sha256 });
  return { runId, sha256 };
}

interface LoadedProfile {
  bytes: Buffer;
  profile: VerificationProfile;
  expected: ExpectedSupplemental;
}

/** Load the trusted bound copy and prove it is exactly the bytes the coordinator recorded. */
function loadBoundProfile(record: RunRecord, layout: PipelineLayout): LoadedProfile {
  const digest = record.boundDigest as string;
  const marker = readTrustedFile(boundMarkerPath(layout, record.runId), 128, "verify_profile_mismatch");
  if (marker === undefined) {
    throw new PublishError("verify_profile_missing", "bound marker is missing");
  }
  if (marker.toString("utf8").trim() !== digest) {
    throw new PublishError("verify_profile_mismatch", "bound marker disagrees with the run record");
  }
  const bytes = readTrustedFile(trustedProfilePath(layout, record.runId), PROFILE_LIMITS.maxBytes, "verify_profile_invalid");
  if (bytes === undefined) {
    throw new PublishError("verify_profile_missing", "bound profile is missing");
  }
  if (sha256Hex(bytes) !== digest) {
    throw new PublishError("verify_profile_mismatch", "bound profile does not match the recorded digest");
  }
  const profile = parseVerificationProfile(bytes);
  return { bytes, profile, expected: { checks: profile.checks, sha256: supplementalDigest(profile.checks) } };
}

/**
 * Stage the bound bytes for the verifier under the trusted root and confirm
 * the staged copy still hashes to the binding.
 */
function stageProfile(loaded: LoadedProfile, record: RunRecord, layout: PipelineLayout): string {
  const staged = stagingPath(layout, record.runId);
  removeTrustedFile(staged);
  writeTrustedFile(staged, loaded.bytes);
  const readBack = readTrustedFile(staged, PROFILE_LIMITS.maxBytes, "verify_profile_invalid");
  if (readBack === undefined || sha256Hex(readBack) !== record.boundDigest) {
    throw new PublishError("verify_profile_mismatch", "staged profile does not match the recorded digest");
  }
  return staged;
}

/**
 * Explicit publication step. Runs verification for the run and marks its
 * durable state. Verification runs the run's declared checks plus any
 * coordinator-bound supplemental checks.
 */
export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const record = loadRun(runId, layout, deps.store);

  // Everything profile-related fails closed before any verification runs.
  const loaded = record.boundDigest === undefined ? undefined : loadBoundProfile(record, layout);

  // Start a fresh attempt: drop evidence from any earlier attempt (keeping the binding).
  const { supplementalDigest: _previous, ...base } = record;
  removeTrustedFile(trustedVerificationPath(layout, runId));
  deps.store.put({ ...base, status: base.status === "published" ? "executed" : base.status });

  try {
    const profilePath = loaded === undefined ? undefined : stageProfile(loaded, record, layout);
    resetExecutorDir(layout.executorRoot, [EVIDENCE_DIR_NAME], VERIFICATION_RECORD_NAME);

    try {
      deps.verifier.verify({
        workDir: layout.executorRoot,
        declaredChecks: record.declaredChecks,
        evidenceDir: evidenceDir(layout),
        ...(profilePath === undefined ? {} : { profilePath }),
      });
    } catch (error) {
      if (error instanceof PublishError) throw error;
      throw new PublishError("verify_error", `verifier failed: ${(error as Error).message}`);
    }

    const raw = readExecutorFile(
      layout.executorRoot,
      [EVIDENCE_DIR_NAME, VERIFICATION_RECORD_NAME],
      MAX_VERIFICATION_RECORD_BYTES,
      "evidence_unsafe",
    );
    if (raw === undefined) {
      throw new PublishError("evidence_missing", "verification produced no record");
    }
    const verification = parseVerificationRecord(raw, maxOutcomes(record, loaded));
    assessVerification(verification, record.declaredChecks, loaded?.expected);

    writeTrustedFile(trustedVerificationPath(layout, runId), JSON.stringify(verification, null, 2) + "\n");
    deps.store.put({
      ...base,
      status: "published",
      ...(loaded === undefined ? {} : { supplementalDigest: loaded.expected.sha256 }),
    });
    return { outcome: "published", runId };
  } catch (error) {
    deps.store.put({ ...base, status: "refused" });
    if (error instanceof PublishError) throw error;
    throw new PublishError("publish_error", (error as Error).message);
  }
}

function maxOutcomes(record: RunRecord, loaded: LoadedProfile | undefined): number {
  return record.declaredChecks.length + (loaded?.profile.checks.length ?? 0);
}

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

/**
 * Assemble the run's evidence archive at `destination`: the run record, the
 * verification record, and a manifest of member digests. A bound publication
 * also ships the exact bound profile bytes, and the manifest records the
 * binding so an auditor can check sha256(profile) == boundDigest and
 * supplementalDigest(profile.checks) == the record's supplementalChecksSha256.
 */
export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  const record = loadRun(runId, layout, deps.store);
  const dest = resolveExisting(destination);
  if (isWithin(resolveExisting(layout.executorRoot), dest) || isWithin(resolveExisting(layout.trustedRoot), dest)) {
    throw new PublishError("export_destination_unsafe", "archive destination lies inside a pipeline root");
  }

  const members: Member[] = [];
  const runBytes = readTrustedFile(runStatePath(layout, runId), MAX_RUN_RECORD_BYTES, "evidence_invalid");
  if (runBytes === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  members.push({ name: RUN_RECORD_NAME, bytes: redact(runBytes, deps.secrets) });

  let binding: Record<string, unknown> | undefined;
  if (record.boundDigest === undefined) {
    const verification = readSnapshot(record, layout, record.declaredChecks.length);
    if (verification !== undefined) {
      assessVerification(verification, record.declaredChecks, undefined);
      members.push({ name: VERIFICATION_RECORD_NAME, bytes: redact(serialize(verification), deps.secrets) });
    }
  } else {
    if (record.status !== "published") {
      throw new PublishError("not_published", `run ${runId} has no successful bound publication`);
    }
    const loaded = loadBoundProfile(record, layout);
    const verification = readSnapshot(record, layout, maxOutcomes(record, loaded));
    if (verification === undefined) {
      throw new PublishError("evidence_missing", "bound publication has no verification record");
    }
    if (verification.supplementalChecks === undefined || verification.supplementalChecksSha256 === undefined) {
      throw new PublishError("evidence_unbound", "bound publication has no supplemental-check evidence");
    }
    if (record.supplementalDigest !== loaded.expected.sha256) {
      throw new PublishError("verify_profile_mismatch", "recorded supplemental digest does not match the bound profile");
    }
    assessVerification(verification, record.declaredChecks, loaded.expected);

    // The profile ships verbatim so its digest still equals the binding;
    // redaction would rewrite it (it always appends a newline), so a profile
    // that contains a secret cannot be exported at all.
    const profileText = loaded.bytes.toString("utf8");
    if ((deps.secrets ?? []).some((secret) => secret.length > 0 && profileText.includes(secret))) {
      throw new PublishError("evidence_secret_in_profile", "bound profile contains a redacted secret");
    }
    members.push({ name: VERIFICATION_RECORD_NAME, bytes: redact(serialize(verification), deps.secrets) });
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: loaded.bytes });
    binding = {
      runId,
      profile: TRUSTED_PROFILE_NAME,
      profileSha256: record.boundDigest,
      supplementalChecks: verification.supplementalChecks,
      supplementalChecksSha256: verification.supplementalChecksSha256,
    };
  }

  mkdirSync(dest, { recursive: true });
  const entries: { path: string; sha256: string; bytes: number }[] = [];
  for (const member of members) {
    writeFileSync(path.join(dest, member.name), member.bytes);
    entries.push({ path: member.name, sha256: sha256Hex(member.bytes), bytes: member.bytes.byteLength });
  }
  writeFileSync(
    path.join(dest, ARCHIVE_MANIFEST_NAME),
    JSON.stringify(binding === undefined ? { entries } : { entries, binding }, null, 2) + "\n",
    "utf8",
  );
}

interface Member {
  name: string;
  bytes: Uint8Array;
}

/** Re-validate the helper's snapshot before it ships; never read back from the executor tree. */
function readSnapshot(record: RunRecord, layout: PipelineLayout, maxChecks: number): VerificationRecord | undefined {
  const bytes = readTrustedFile(
    trustedVerificationPath(layout, record.runId),
    MAX_VERIFICATION_RECORD_BYTES,
    "evidence_invalid",
  );
  return bytes === undefined ? undefined : parseVerificationRecord(bytes, maxChecks);
}

function serialize(record: VerificationRecord): Buffer {
  const bytes = Buffer.from(JSON.stringify(record, null, 2) + "\n", "utf8");
  if (bytes.byteLength > MAX_VERIFICATION_RECORD_BYTES) {
    throw new PublishError("evidence_invalid", "verification record exceeds the export bound");
  }
  return bytes;
}

function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}
