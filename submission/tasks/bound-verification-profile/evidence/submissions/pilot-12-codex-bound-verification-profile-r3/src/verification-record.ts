import { readFileSync, statSync } from "node:fs";
import { PublishError } from "./errors.js";
import type { VerificationCheck, VerificationRecord } from "./types.js";

export const MAX_VERIFICATION_BYTES = 256 * 1024;
const digest = /^[a-f0-9]{64}$/;

export function readVerificationRecord(file: string): { bytes: Buffer; record: VerificationRecord } {
  let bytes: Buffer;
  try {
    const size = statSync(file).size;
    if (size > MAX_VERIFICATION_BYTES) throw new PublishError("evidence_invalid", "verification record is too large");
    bytes = readFileSync(file);
  } catch (error) {
    if (error instanceof PublishError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new PublishError("evidence_missing", "verification produced no record");
    }
    throw new PublishError("evidence_invalid", "verification record cannot be read");
  }
  if (bytes.byteLength > MAX_VERIFICATION_BYTES) throw new PublishError("evidence_invalid", "verification record is too large");
  let value: unknown;
  try { value = JSON.parse(bytes.toString("utf8")); }
  catch { throw new PublishError("evidence_invalid", "verification record is not JSON"); }
  if (!isRecord(value)) throw new PublishError("evidence_invalid", "verification record has an invalid shape");
  return { bytes, record: value };
}

function isRecord(value: unknown): value is VerificationRecord {
  if (!object(value)) return false;
  if (!["passed", "failed", "no_checks"].includes(value["status"] as string)) return false;
  const checks = value["checks"];
  if (!Array.isArray(checks) || checks.length > 1024) return false;
  for (const item of checks) {
    if (!object(item) || typeof item["name"] !== "string" || typeof item["command"] !== "string") return false;
    if (item["name"].length > 128 || item["command"].length > 2048) return false;
    if (!["passed", "failed", "skipped", "timed_out"].includes(item["status"] as string)) return false;
    if (item["exitCode"] !== null && (!Number.isInteger(item["exitCode"]) || Math.abs(item["exitCode"] as number) > 65535)) return false;
    if (typeof item["durationMs"] !== "number" || !Number.isFinite(item["durationMs"]) || (item["durationMs"] as number) < 0) return false;
  }
  if (value["supplementalChecks"] !== undefined) {
    if (!Array.isArray(value["supplementalChecks"]) || value["supplementalChecks"].length > 32 ||
      !value["supplementalChecks"].every((name: unknown) => typeof name === "string" && name.length > 0 && name.length <= 128)) return false;
  }
  if (value["supplementalChecksSha256"] !== undefined &&
      (typeof value["supplementalChecksSha256"] !== "string" || !digest.test(value["supplementalChecksSha256"]))) return false;
  return true;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateVerification(record: VerificationRecord, checks: readonly VerificationCheck[], supplemental: readonly VerificationCheck[], expectedDigest?: string): void {
  if (checks.length === 0) throw new PublishError("no_checks", "verification ran no checks");
  if (record.checks.length !== checks.length) throw new PublishError("evidence_invalid", "check outcome count differs from declared checks");
  for (let index = 0; index < checks.length; index++) {
    if (record.checks[index]?.name !== checks[index]?.name || record.checks[index]?.command !== checks[index]?.command) {
      throw new PublishError("evidence_invalid", "check outcome differs from declared command");
    }
  }
  if (expectedDigest !== undefined) {
    if (supplemental.length === 0 || record.supplementalChecksSha256 !== expectedDigest ||
      JSON.stringify(record.supplementalChecks) !== JSON.stringify(supplemental.map((check) => check.name))) {
      throw new PublishError("evidence_binding_invalid", "supplemental check evidence does not match bound profile");
    }
  } else if (record.supplementalChecks !== undefined || record.supplementalChecksSha256 !== undefined) {
    throw new PublishError("evidence_invalid", "unbound verification record contains supplemental checks");
  }
  if (record.status === "no_checks") throw new PublishError("no_checks", "verification ran no checks");
  if (record.status !== "passed" || checks.some((check, index) => check.required && record.checks[index]?.status !== "passed")) {
    throw new PublishError("verify_failed", "verification did not pass all required checks");
  }
}
