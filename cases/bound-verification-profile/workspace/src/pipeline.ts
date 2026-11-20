import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PublishError, notImplemented } from "./errors.js";
import type { PipelineLayout } from "./layout.js";
import {
  ARCHIVE_MANIFEST_NAME,
  RUN_RECORD_NAME,
  VERIFICATION_RECORD_NAME,
  evidenceDir,
  runStatePath,
  verificationRecordPath,
} from "./layout.js";
import { sha256Hex } from "./profile.js";
import { redactText } from "./redact.js";
import type { RunRecord, RunStore } from "./records.js";
import type { VerificationRecord } from "./types.js";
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
  _runId: string,
  _profile: Uint8Array,
  _layout: PipelineLayout,
  _store: RunStore,
): BoundProfile {
  notImplemented("profile binding");
}

/**
 * Explicit publication step. Runs verification for the run and marks its
 * durable state. Verification runs the run's declared checks plus any
 * coordinator-bound supplemental checks.
 */
export function publish(runId: string, layout: PipelineLayout, deps: PublishDeps): PublicationResult {
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  if (record.boundDigest !== undefined) {
    notImplemented("publication with a bound verification profile");
  }

  const evidence = evidenceDir(layout);
  deps.verifier.verify({
    workDir: layout.executorRoot,
    declaredChecks: record.declaredChecks,
    evidenceDir: evidence,
  });
  const verification = readVerification(verificationRecordPath(layout));
  if (verification === undefined) {
    throw new PublishError("evidence_missing", "verification produced no record");
  }
  if (verification.status === "no_checks") {
    throw new PublishError("no_checks", "verification ran no checks");
  }
  if (verification.status !== "passed") {
    throw new PublishError("verify_failed", `verification status: ${verification.status}`);
  }

  deps.store.put({ ...record, status: "published" });
  return { outcome: "published", runId };
}

export interface ExportDeps {
  store: RunStore;
  secrets?: readonly string[];
}

/**
 * Assemble the run's evidence archive at `destination`: the run record, the
 * verification record, and a manifest of member digests.
 */
export function exportEvidence(runId: string, layout: PipelineLayout, deps: ExportDeps, destination: string): void {
  const record = deps.store.get(runId);
  if (record === undefined) {
    throw new PublishError("run_unknown", `no run record for ${runId}`);
  }
  if (record.boundDigest !== undefined) {
    notImplemented("evidence export for a bound publication");
  }

  const members = collectMembers(record, layout, deps);
  mkdirSync(destination, { recursive: true });
  const entries: { path: string; sha256: string; bytes: number }[] = [];
  for (const member of members) {
    writeFileSync(path.join(destination, member.name), member.bytes);
    entries.push({ path: member.name, sha256: sha256Hex(member.bytes), bytes: member.bytes.byteLength });
  }
  writeFileSync(
    path.join(destination, ARCHIVE_MANIFEST_NAME),
    JSON.stringify({ entries }, null, 2) + "\n",
    "utf8",
  );
}

interface Member {
  name: string;
  bytes: Uint8Array;
}

function collectMembers(record: RunRecord, layout: PipelineLayout, deps: ExportDeps): Member[] {
  const members: Member[] = [];
  const runFile = runStatePath(layout, record.runId);
  if (existsSync(runFile)) {
    members.push({ name: RUN_RECORD_NAME, bytes: redact(readFileSync(runFile), deps.secrets) });
  }
  const verificationFile = verificationRecordPath(layout);
  if (existsSync(verificationFile)) {
    members.push({
      name: VERIFICATION_RECORD_NAME,
      bytes: redact(readFileSync(verificationFile), deps.secrets),
    });
  }
  return members;
}

function redact(bytes: Uint8Array, secrets: readonly string[] | undefined): Uint8Array {
  if (secrets === undefined || secrets.length === 0) return bytes;
  return Buffer.from(redactText(Buffer.from(bytes).toString("utf8"), secrets), "utf8");
}

function readVerification(file: string): VerificationRecord | undefined {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as VerificationRecord;
  } catch {
    return undefined;
  }
}
