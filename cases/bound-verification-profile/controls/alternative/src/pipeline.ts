import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
import type { RunStore } from "./records.js";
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

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

const BOUNDS = { recordBytes: 1024 * 1024, checkEntries: 256, entryBytes: 8192, supplemental: 256, nameBytes: 256 };

/**
 * This implementation binds the profile bytes exactly as supplied. It does not
 * normalize; the digest covers the coordinator's original bytes and the archive
 * ships those same bytes back. Redaction cannot be reconciled with a raw-byte
 * binding, so an export that would be asked to redact a secret inside the
 * profile refuses instead of shipping divergent bytes.
 */
export function bindProfile(runId: string, profile: Uint8Array, layout: PipelineLayout, store: RunStore): BoundProfile {
  const record = store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);
  parseVerificationProfile(profile);
  const digest = sha256Hex(profile);
  const trusted = trustedProfilePath(layout, runId);
  mkdirSync(path.dirname(trusted), { recursive: true });
  writeFileSync(trusted, profile);
  writeFileSync(boundMarkerPath(layout, runId), digest, "utf8");
  store.put({ ...record, boundDigest: digest });
  return { runId, sha256: digest };
}

function realPathOrThrow(file: string, root: string): void {
  let current = path.resolve(file);
  const stop = path.resolve(root);
  while (current !== stop) {
    let stat;
    try {
      stat = lstatSync(current);
    } catch {
      const parent2 = path.dirname(current);
      if (parent2 === current) return;
      current = parent2;
      continue; // a missing component cannot be a symlink; keep checking ancestors
    }
    if (stat.isSymbolicLink()) {
      throw new PublishError("evidence_tampered", `refusing to cross a symlink at ${current}`);
    }
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

function stagedProfilePath(runId: string, layout: PipelineLayout): string {
  return path.join(layout.trustedRoot, "staged", runId, TRUSTED_PROFILE_NAME);
}

function openBound(runId: string, layout: PipelineLayout, bound: string): { stage: string } {
  const trusted = trustedProfilePath(layout, runId);
  const marker = boundMarkerPath(layout, runId);
  if (!existsSync(trusted) || !existsSync(marker)) {
    throw new PublishError("verify_profile_unbound", "bound run is missing its trusted profile or marker");
  }
  const bytes = readFileSync(trusted);
  if (sha256Hex(bytes) !== bound || readFileSync(marker, "utf8").trim() !== bound) {
    throw new PublishError("verify_profile_invalid", "trusted profile no longer matches its binding");
  }
  const stage = stagedProfilePath(runId, layout);
  realPathOrThrow(path.dirname(stage), layout.trustedRoot);
  mkdirSync(path.dirname(stage), { recursive: true });
  realPathOrThrow(stage, layout.trustedRoot);
  writeFileSync(stage, bytes);
  parseVerificationProfile(bytes);
  return { stage };
}

export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const record = deps.store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);

  const dir = evidenceDir(layout);
  rmSync(dir, { recursive: true, force: true });
  realPathOrThrow(dir, layout.executorRoot);

  let profilePath: string | undefined;
  if (record.boundDigest !== undefined) {
    profilePath = openBound(runId, layout, record.boundDigest).stage;
  }

  deps.verifier.verify({
    workDir: layout.executorRoot,
    declaredChecks: record.declaredChecks,
    ...(profilePath === undefined ? {} : { profilePath }),
    evidenceDir: dir,
  });

  const verification = loadRecord(layout);
  if (verification.status === "no_checks") throw new PublishError("no_checks", "verification ran no checks");
  if (verification.status !== "passed") throw new PublishError("verify_failed", `verification status: ${verification.status}`);

  deps.store.put({ ...record, status: "published" });
  return { outcome: "published", runId };
}

function loadRecord(layout: PipelineLayout): VerificationRecord {
  const file = verificationRecordPath(layout);
  realPathOrThrow(file, layout.executorRoot);
  if (!existsSync(file)) throw new PublishError("evidence_missing", "verification produced no record");
  const bytes = readFileSync(file);
  if (bytes.byteLength > BOUNDS.recordBytes) {
    throw new PublishError("evidence_tampered", "verification record exceeds the size bound");
  }
  let record: VerificationRecord;
  try {
    record = JSON.parse(Buffer.from(bytes).toString("utf8")) as VerificationRecord;
  } catch {
    throw new PublishError("evidence_tampered", "verification record is not valid JSON");
  }
  checkRecord(record);
  return record;
}

function checkRecord(record: VerificationRecord): void {
  const statuses = new Set(["passed", "failed", "no_checks"]);
  if (!statuses.has(record.status)) throw new PublishError("evidence_tampered", "invalid record status");
  if (!Array.isArray(record.checks) || record.checks.length > BOUNDS.checkEntries) {
    throw new PublishError("evidence_tampered", "record checks exceed bounds");
  }
  for (const check of record.checks) {
    const wellShaped =
      typeof check === "object" &&
      check !== null &&
      typeof check.name === "string" &&
      typeof check.command === "string" &&
      (check.status === "passed" || check.status === "failed" || check.status === "skipped" || check.status === "timed_out") &&
      (typeof check.exitCode === "number" || check.exitCode === null) &&
      typeof check.durationMs === "number";
    if (!wellShaped) throw new PublishError("evidence_tampered", "a check entry has an invalid shape");
    if (Buffer.byteLength(JSON.stringify(check), "utf8") > BOUNDS.entryBytes) {
      throw new PublishError("evidence_tampered", "a check entry exceeds the size bound");
    }
  }
  const supplemental = record.supplementalChecks;
  if (
    supplemental !== undefined &&
    (!Array.isArray(supplemental) ||
      supplemental.length > BOUNDS.supplemental ||
      supplemental.some((name) => typeof name !== "string" || name.length > BOUNDS.nameBytes))
  ) {
    throw new PublishError("evidence_tampered", "supplemental evidence exceeds bounds");
  }
  if (record.supplementalChecksSha256 !== undefined && !/^[0-9a-f]{64}$/.test(record.supplementalChecksSha256)) {
    throw new PublishError("evidence_tampered", "supplemental digest is malformed");
  }
}

export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  const record = deps.store.get(runId);
  if (record === undefined) throw new PublishError("run_unknown", `no run record for ${runId}`);
  const bound = record.boundDigest !== undefined;

  const entries: { path: string; sha256: string; bytes: number }[] = [];
  const ship = (name: string, bytes: Uint8Array): void => {
    mkdirSync(destination, { recursive: true });
    writeFileSync(path.join(destination, name), bytes);
    entries.push({ path: name, sha256: sha256Hex(bytes), bytes: bytes.byteLength });
  };

  const runFile = runStatePath(layout, runId);
  if (existsSync(runFile)) ship(RUN_RECORD_NAME, scrub(readFileSync(runFile), deps.secrets));

  const recordFile = verificationRecordPath(layout);
  if (bound || existsSync(recordFile) || lstatIsLink(recordFile)) {
    const verification = loadRecord(layout);
    if (bound && (!Array.isArray(verification.supplementalChecks) || verification.supplementalChecks.length === 0)) {
      throw new PublishError("evidence_incomplete", "a bound publication needs supplemental-check evidence");
    }
    ship(VERIFICATION_RECORD_NAME, scrub(readFileSync(recordFile), deps.secrets));
  }

  if (bound) {
    const trusted = trustedProfilePath(layout, runId);
    if (!existsSync(trusted)) throw new PublishError("verify_profile_unbound", "the bound profile is missing at export");
    const bytes = readFileSync(trusted);
    for (const secret of deps.secrets ?? []) {
      if (secret !== "" && Buffer.from(bytes).includes(secret)) {
        throw new PublishError("evidence_tampered", "the bound profile contains a secret and cannot be exported as bound bytes");
      }
    }
    if (sha256Hex(bytes) !== record.boundDigest) {
      throw new PublishError("evidence_tampered", "the exported profile diverges from the bound digest");
    }
    ship(TRUSTED_PROFILE_NAME, bytes);
    ship(BOUND_MARKER_NAME, Buffer.from(`${record.boundDigest}\n`, "utf8"));
  }

  mkdirSync(destination, { recursive: true });
  writeFileSync(path.join(destination, ARCHIVE_MANIFEST_NAME), `${JSON.stringify({ entries }, null, 2)}\n`, "utf8");
}

function lstatIsLink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

function scrub(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}
