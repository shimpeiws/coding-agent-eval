import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME, BOUND_MARKER_NAME, RUN_RECORD_NAME, TRUSTED_PROFILE_NAME,
  VERIFICATION_RECORD_NAME, boundMarkerPath, evidenceDir, runStatePath, stagingPath,
  trustedProfilePath, verificationRecordPath,
} from "./layout.js";
import { PROFILE_LIMITS, parseBoundProfile, parseVerificationProfile, sha256Hex, supplementalDigest } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import { assertRunId, safeArchiveDestination, safeEvidencePath, safeTrustedPath } from "./safe-path.js";
import type { VerificationCheck } from "./types.js";
import { MAX_VERIFICATION_BYTES, readVerificationRecord, validateVerification } from "./verification-record.js";
import type { Verifier } from "./verifier.js";

export interface PublishDeps {
  store: RunStore;
  verifier: Verifier;
  secrets?: readonly string[];
}
export interface PublicationResult { outcome: "published"; runId: string }
export interface BoundProfile { runId: string; sha256: string }

export function bindProfile(runId: string, profile: Uint8Array, layout: PipelineLayout, store: RunStore): BoundProfile {
  assertRunId(runId);
  const record = store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);
  let parsed;
  try { parsed = parseVerificationProfile(profile); }
  catch (error) { throw new PublishError("verify_profile_invalid", (error as Error).message); }
  const bytes = Buffer.from(profile);
  const sha256 = sha256Hex(bytes);
  const original = trustedProfilePath(layout, runId);
  const stage = stagingPath(layout, runId);
  const marker = boundMarkerPath(layout, runId);
  for (const file of [original, stage, marker]) safeTrustedPath(layout, file, true);
  writeFileSync(original, bytes);
  writeFileSync(stage, bytes);
  writeFileSync(marker, `${sha256}\n`, "utf8");
  store.put({ ...record, boundDigest: sha256, supplementalDigest: supplementalDigest(parsed.checks), verificationDigest: undefined, status: "executed" });
  return { runId, sha256 };
}

function boundProfile(runId: string, layout: PipelineLayout, record: RunRecord): { bytes: Buffer; checks: VerificationCheck[]; checkDigest: string } {
  const original = trustedProfilePath(layout, runId);
  const stage = stagingPath(layout, runId);
  const marker = boundMarkerPath(layout, runId);
  for (const file of [original, stage, marker]) safeTrustedPath(layout, file);
  try {
    if (statSync(stage).size > PROFILE_LIMITS.maxBytes || statSync(original).size > PROFILE_LIMITS.maxBytes || statSync(marker).size > 65) {
      throw new PublishError("verify_profile_binding_invalid", "bound profile bytes exceed the coordinator limit");
    }
    const bytes = readFileSync(stage);
    const originalBytes = readFileSync(original);
    const markerDigest = readFileSync(marker, "utf8");
    if (sha256Hex(bytes) !== record.boundDigest || sha256Hex(originalBytes) !== record.boundDigest || markerDigest !== `${record.boundDigest}\n`) {
      throw new PublishError("verify_profile_binding_invalid", "staged profile differs from the coordinator binding");
    }
    const parsed = parseBoundProfile(bytes);
    const checkDigest = supplementalDigest(parsed.checks);
    if (record.supplementalDigest !== checkDigest) {
      throw new PublishError("verify_profile_binding_invalid", "bound check digest differs from the profile");
    }
    return { bytes, checks: parsed.checks, checkDigest };
  } catch (error) {
    if (error instanceof PublishError) throw error;
    throw new PublishError("verify_profile_binding_invalid", "bound profile is missing or malformed");
  }
}

export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  assertRunId(runId);
  const record = deps.store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);
  try {
    const profile = record.boundDigest === undefined ? undefined : boundProfile(runId, layout, record);
    const verificationFile = verificationRecordPath(layout);
    const evidence = evidenceDir(layout);
    safeEvidencePath(layout, verificationFile);
    // Every attempt starts without a verification record from an earlier attempt.
    rmSync(verificationFile, { force: true });
    deps.verifier.verify({ workDir: layout.executorRoot, declaredChecks: record.declaredChecks,
      evidenceDir: evidence, ...(profile === undefined ? {} : { profilePath: stagingPath(layout, runId) }) });
    safeEvidencePath(layout, verificationFile);
    const verification = readVerificationRecord(verificationFile);
    validateVerification(verification.record, [...record.declaredChecks, ...(profile?.checks ?? [])], profile?.checks ?? [], profile?.checkDigest);
    deps.store.put({ ...record, status: "published", verificationDigest: sha256Hex(verification.bytes), ...(profile === undefined ? {} : { supplementalDigest: profile.checkDigest }) });
    return { outcome: "published", runId };
  } catch (error) {
    deps.store.put({ ...record, status: "refused", verificationDigest: undefined });
    if (error instanceof PublishError) throw error;
    throw new PublishError("verify_error", (error as Error).message);
  }
}

export interface ExportDeps { store: RunStore; secrets?: readonly string[] }
interface Member { name: string; bytes: Uint8Array }

export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  assertRunId(runId);
  const record = deps.store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);
  if (record.status !== "published") throw new PublishError("publication_not_published", "run has not passed publication");
  const profile = record.boundDigest === undefined ? undefined : boundProfile(runId, layout, record);
  safeEvidencePath(layout, verificationRecordPath(layout));
  const verification = readVerificationRecord(verificationRecordPath(layout));
  validateVerification(verification.record, [...record.declaredChecks, ...(profile?.checks ?? [])], profile?.checks ?? [], profile?.checkDigest);
  if (profile !== undefined && record.verificationDigest !== sha256Hex(verification.bytes)) {
    throw new PublishError("evidence_binding_invalid", "verification record differs from the successful attempt");
  }
  const runFile = runStatePath(layout, runId);
  safeTrustedPath(layout, runFile);
  const members: Member[] = [
    { name: RUN_RECORD_NAME, bytes: redact(readFileSync(runFile), deps.secrets) },
    { name: VERIFICATION_RECORD_NAME, bytes: redact(verification.bytes, deps.secrets) },
  ];
  if (profile !== undefined) {
    // Profile bytes and their digest must remain exact in the archive.
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: profile.bytes });
    members.push({ name: BOUND_MARKER_NAME, bytes: Buffer.from(`${record.boundDigest}\n`) });
    try {
      const archivedRun = JSON.parse(Buffer.from(members[0]!.bytes).toString("utf8")) as RunRecord;
      const archivedVerification = JSON.parse(Buffer.from(members[1]!.bytes).toString("utf8"));
      if (archivedRun.boundDigest !== record.boundDigest || archivedRun.supplementalDigest !== profile.checkDigest ||
          archivedRun.verificationDigest !== sha256Hex(members[1]!.bytes) ||
          members[1]!.bytes.byteLength > MAX_VERIFICATION_BYTES) {
        throw new PublishError("evidence_binding_invalid", "redaction changed the archived binding");
      }
      validateVerification(archivedVerification, [...record.declaredChecks, ...profile.checks], profile.checks, profile.checkDigest);
    } catch {
      throw new PublishError("evidence_binding_invalid", "redaction changed the archived verification binding");
    }
  }
  safeArchiveDestination(layout, destination, [...members.map((member) => member.name), ARCHIVE_MANIFEST_NAME]);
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
