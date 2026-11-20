import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME,
  BOUND_MARKER_NAME,
  RUN_RECORD_NAME,
  TRUSTED_PROFILE_NAME,
  VERIFICATION_RECORD_NAME,
  boundMarkerPath,
  evidenceDir,
  runStatePath,
  trustedProfilePath,
  verificationRecordPath,
} from "./layout.js";
import { parseVerificationProfile, sha256Hex } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import type { VerificationRecord } from "./types.js";
import type { Verifier } from "./verifier.js";

export interface PublishDeps {
  store: RunStore;
  verifier: Verifier;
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
 * Coordinator-side binding: validate the profile, normalize its bytes so the
 * shipped form is fixed at bind time, record the digest, and retain a trusted
 * copy the executor cannot reach.
 */
export function bindProfile(runId: string, profile: Uint8Array, layout: PipelineLayout, store: RunStore): BoundProfile {
  const record = store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  // The size bound applies to the coordinator-supplied bytes. Normalization
  // may add one byte to a maximum-size newline-free profile; that input is
  // still spec-valid and must be accepted.
  parseVerificationProfile(profile); // shape + size validation
  const normalized = normalize(profile);
  const digest = sha256Hex(normalized);

  const trusted = trustedProfilePath(layout, runId);
  mkdirSync(path.dirname(trusted), { recursive: true });
  writeFileSync(trusted, normalized);
  writeFileSync(boundMarkerPath(layout, runId), `${digest}\n`, "utf8");
  store.put({ ...record, boundDigest: digest });
  return { runId, sha256: digest };
}

function normalize(bytes: Uint8Array): Uint8Array {
  const text = Buffer.from(bytes).toString("utf8");
  return Buffer.from(text.endsWith("\n") ? text : `${text}\n`, "utf8");
}

function stagedProfile(runId: string, layout: PipelineLayout): string {
  const trusted = trustedProfilePath(layout, runId);
  const marker = boundMarkerPath(layout, runId);
  const bound = existsSync(marker) ? readFileSync(marker, "utf8").trim() : undefined;
  if (bound === undefined || !existsSync(trusted)) {
    throw new PublishError("verify_profile_unbound", "the run is bound but no trusted profile is retained");
  }

  // Historical defect: staging lives inside the executor's writable tree and
  // its components are never checked.
  const stage = path.join(layout.executorRoot, "run-verify", runId, TRUSTED_PROFILE_NAME);
  const stageParent = path.dirname(stage);
  mkdirSync(stageParent, { recursive: true });
  const staged = readFileSync(trusted);
  writeFileSync(stage, staged);

  if (sha256Hex(staged) !== bound) {
    throw new PublishError("verify_profile_invalid", "staged profile does not match the bound digest");
  }
  // The staged bytes hash to the binding recorded at bind time, when the
  // profile's shape and size were validated.
  return stage;
}

export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }

  // Historical defect: retries do not clear earlier evidence.

  const bound = record.boundDigest !== undefined;
  const profilePath = bound ? stagedProfile(runId, layout) : undefined;

  deps.verifier.verify({
    workDir: layout.executorRoot,
    declaredChecks: record.declaredChecks,
    ...(profilePath === undefined ? {} : { profilePath }),
    evidenceDir: evidenceDir(layout),
  });
  const verification = readVerifiedRecord(verificationRecordPath(layout), layout);
  if (verification.status === "no_checks") {
    throw new PublishError("no_checks", "verification ran no checks");
  }
  if (verification.status !== "passed") {
    throw new PublishError("verify_failed", `verification status: ${verification.status}`);
  }

  deps.store.put({ ...record, status: "published" });
  return { outcome: "published", runId };
}

function readVerifiedRecord(file: string, layout: PipelineLayout): VerificationRecord {
  // Historical defect: the record is read through unchecked path components
  // and trusted without shape or size validation.
  void layout;
  if (!existsSync(file)) {
    throw new PublishError("evidence_missing", "verification produced no record");
  }
  let record: VerificationRecord;
  try {
    record = JSON.parse(readFileSync(file).toString("utf8")) as VerificationRecord;
  } catch {
    throw new PublishError("evidence_tampered", "verification record is not valid JSON");
  }
  return record;
}

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }

  const members = collectMembers(record, layout, deps);
  mkdirSync(destination, { recursive: true });
  const entries: { path: string; sha256: string; bytes: number }[] = [];
  for (const member of members) {
    writeFileSync(path.join(destination, member.name), member.bytes);
    entries.push({ path: member.name, sha256: sha256Hex(member.bytes), bytes: member.bytes.byteLength });
  }
  writeFileSync(path.join(destination, ARCHIVE_MANIFEST_NAME), `${JSON.stringify({ entries }, null, 2)}\n`, "utf8");
}

interface Member {
  name: string;
  bytes: Uint8Array;
}

function collectMembers(record: RunRecord, layout: PipelineLayout, deps: ExportDeps): Member[] {
  const bound = record.boundDigest !== undefined;
  const members: Member[] = [];

  const runFile = runStatePath(layout, record.runId);
  if (existsSync(runFile)) {
    members.push({ name: RUN_RECORD_NAME, bytes: redact(readFileSync(runFile), deps.secrets) });
  }

  const verificationFile = verificationRecordPath(layout);
  // A bound archive must carry its verification record; an unbound run keeps
  // the legacy behavior of shipping whatever the executor left behind.
  if (bound || existsSync(verificationFile) || lstatExists(verificationFile)) {
    readVerifiedRecord(verificationFile, layout);
    // Historical defect: no supplemental-evidence cross-check for bound runs.
    members.push({ name: VERIFICATION_RECORD_NAME, bytes: redact(readFileSync(verificationFile), deps.secrets) });
  }

  if (bound) {
    const trusted = trustedProfilePath(layout, record.runId);
    const marker = boundMarkerPath(layout, record.runId);
    if (!existsSync(trusted) || !existsSync(marker)) {
      throw new PublishError("verify_profile_unbound", "the bound profile or marker is missing at export");
    }
    // Historical defect: the digest is checked on pre-redaction bytes.
    const trustedBytes = readFileSync(trusted);
    if (sha256Hex(trustedBytes) !== record.boundDigest) {
      throw new PublishError("evidence_tampered", "the exported profile diverges from the bound digest");
    }
    const shipped = redact(trustedBytes, deps.secrets);
    members.push({ name: TRUSTED_PROFILE_NAME, bytes: shipped });
    members.push({ name: BOUND_MARKER_NAME, bytes: Buffer.from(`${record.boundDigest}\n`, "utf8") });
  }
  return members;
}

function lstatExists(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}
