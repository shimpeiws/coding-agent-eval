import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { PublishError } from "./errors.js";
import type { CheckOutcome, VerificationRecord } from "./types.js";

/** Upper bound on a verification record the helper will read or ship. */
export const MAX_VERIFICATION_RECORD_BYTES = 1024 * 1024;
/** Upper bound on the number of check outcomes in a verification record. */
export const MAX_VERIFICATION_CHECKS = 256;

const OUTCOME_STATUSES: readonly string[] = ["passed", "failed", "skipped", "timed_out"];
const RECORD_STATUSES: readonly string[] = ["passed", "failed", "no_checks"];
const RECORD_KEYS: readonly string[] = ["status", "checks", "supplementalChecks", "supplementalChecksSha256"];
const OUTCOME_KEYS: readonly string[] = ["name", "command", "status", "exitCode", "durationMs"];
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * Read a regular file without following a final-component symlink, refusing
 * anything larger than `maxBytes`. Returns undefined when the file is absent.
 */
export function readBoundedFile(file: string, maxBytes: number, failureClass: string): Buffer | undefined {
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new PublishError(failureClass, `cannot open ${file}: ${(error as Error).message}`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) {
      throw new PublishError(failureClass, `${file} is not a regular file`);
    }
    if (stat.size > maxBytes) {
      throw new PublishError(failureClass, `${file} exceeds ${maxBytes} bytes`);
    }
    // Read one byte past the bound so growth after fstat is still detected.
    const buffer = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = readSync(fd, buffer, length, buffer.length - length, null);
      if (read === 0) break;
      length += read;
    }
    if (length > maxBytes) {
      throw new PublishError(failureClass, `${file} exceeds ${maxBytes} bytes`);
    }
    return buffer.subarray(0, length);
  } finally {
    closeSync(fd);
  }
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isOutcome(value: unknown): value is CheckOutcome {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const outcome = value as Record<string, unknown>;
  if (!hasOnlyKeys(outcome, OUTCOME_KEYS)) return false;
  if (typeof outcome["name"] !== "string" || typeof outcome["command"] !== "string") return false;
  if (typeof outcome["status"] !== "string" || !OUTCOME_STATUSES.includes(outcome["status"])) return false;
  const exitCode = outcome["exitCode"];
  if (exitCode !== null && !Number.isInteger(exitCode)) return false;
  const durationMs = outcome["durationMs"];
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return false;
  return true;
}

/**
 * Shape-validate verification record bytes. The record is verifier-authored
 * data; anything outside the expected shape or size is refused as
 * `evidence_invalid`.
 */
export function parseVerificationRecord(bytes: Uint8Array): VerificationRecord {
  if (bytes.byteLength > MAX_VERIFICATION_RECORD_BYTES) {
    throw new PublishError("evidence_invalid", `verification record exceeds ${MAX_VERIFICATION_RECORD_BYTES} bytes`);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new PublishError("evidence_invalid", "verification record is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new PublishError("evidence_invalid", "verification record is not a JSON object");
  }
  const record = value as Record<string, unknown>;
  if (!hasOnlyKeys(record, RECORD_KEYS)) {
    throw new PublishError("evidence_invalid", "verification record has unexpected fields");
  }
  if (typeof record["status"] !== "string" || !RECORD_STATUSES.includes(record["status"])) {
    throw new PublishError("evidence_invalid", "verification record status is invalid");
  }
  const checks = record["checks"];
  if (!Array.isArray(checks) || checks.length > MAX_VERIFICATION_CHECKS || !checks.every(isOutcome)) {
    throw new PublishError("evidence_invalid", "verification record checks are invalid");
  }
  const names = record["supplementalChecks"];
  const digest = record["supplementalChecksSha256"];
  if ((names === undefined) !== (digest === undefined)) {
    throw new PublishError("evidence_invalid", "verification record supplemental fields are incomplete");
  }
  if (names !== undefined) {
    if (
      !Array.isArray(names) ||
      names.length === 0 ||
      names.length > MAX_VERIFICATION_CHECKS ||
      !names.every((name) => typeof name === "string")
    ) {
      throw new PublishError("evidence_invalid", "verification record supplementalChecks is invalid");
    }
    if (typeof digest !== "string" || !SHA256_HEX.test(digest)) {
      throw new PublishError("evidence_invalid", "verification record supplementalChecksSha256 is invalid");
    }
  }
  return value as VerificationRecord;
}
