import { PublishError } from "./errors.js";
import { PROFILE_LIMITS } from "./profile.js";
import type { CheckOutcome, VerificationCheck, VerificationRecord } from "./types.js";

/** Upper bound on a verification record read back from the executor or shipped in an archive. */
export const MAX_VERIFICATION_RECORD_BYTES = 256 * 1024;

const RECORD_KEYS = new Set(["status", "checks", "supplementalChecks", "supplementalChecksSha256"]);
const OUTCOME_KEYS = new Set(["name", "command", "status", "exitCode", "durationMs"]);
const RECORD_STATUSES = new Set(["passed", "failed", "no_checks"]);
const OUTCOME_STATUSES = new Set(["passed", "failed", "skipped", "timed_out"]);
const SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_STRING = 64 * 1024;

function invalid(detail: string): never {
  throw new PublishError("evidence_invalid", detail);
}

function boundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function parseOutcome(value: unknown): CheckOutcome {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid("check outcome is not an object");
  const o = value as Record<string, unknown>;
  for (const key of Object.keys(o)) if (!OUTCOME_KEYS.has(key)) invalid(`unexpected outcome field ${key}`);
  if (!boundedString(o["name"], MAX_STRING) || o["name"].length === 0) invalid("outcome name invalid");
  if (!boundedString(o["command"], MAX_STRING)) invalid("outcome command invalid");
  if (typeof o["status"] !== "string" || !OUTCOME_STATUSES.has(o["status"])) invalid("outcome status invalid");
  const exitCode = o["exitCode"];
  if (exitCode !== null && !(typeof exitCode === "number" && Number.isInteger(exitCode))) invalid("outcome exitCode invalid");
  const duration = o["durationMs"];
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) invalid("outcome durationMs invalid");
  return {
    name: o["name"],
    command: o["command"],
    status: o["status"] as CheckOutcome["status"],
    exitCode: exitCode as number | null,
    durationMs: duration,
  };
}

/**
 * Size-bound and shape-validate a verification record. Returns a canonical
 * copy holding only the known fields; anything else is `evidence_invalid`.
 */
export function parseVerificationRecord(bytes: Uint8Array, maxChecks: number): VerificationRecord {
  if (bytes.byteLength > MAX_VERIFICATION_RECORD_BYTES) invalid(`record exceeds ${MAX_VERIFICATION_RECORD_BYTES} bytes`);
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    invalid("record is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid("record is not a JSON object");
  const r = value as Record<string, unknown>;
  for (const key of Object.keys(r)) if (!RECORD_KEYS.has(key)) invalid(`unexpected record field ${key}`);
  if (typeof r["status"] !== "string" || !RECORD_STATUSES.has(r["status"])) invalid("record status invalid");
  const checks = r["checks"];
  if (!Array.isArray(checks) || checks.length > maxChecks) invalid("record checks invalid");
  const record: VerificationRecord = {
    status: r["status"] as VerificationRecord["status"],
    checks: checks.map(parseOutcome),
  };
  const names = r["supplementalChecks"];
  const digest = r["supplementalChecksSha256"];
  if ((names === undefined) !== (digest === undefined)) invalid("supplemental evidence is incomplete");
  if (names !== undefined) {
    if (!Array.isArray(names) || names.length === 0 || names.length > PROFILE_LIMITS.maxChecks) {
      invalid("supplementalChecks invalid");
    }
    for (const name of names) {
      if (!boundedString(name, PROFILE_LIMITS.maxNameLength) || name.length === 0) invalid("supplemental name invalid");
    }
    if (typeof digest !== "string" || !SHA256_HEX.test(digest)) invalid("supplementalChecksSha256 invalid");
    record.supplementalChecks = names as string[];
    record.supplementalChecksSha256 = digest;
  }
  return record;
}

export interface ExpectedSupplemental {
  checks: readonly VerificationCheck[];
  sha256: string;
}

/**
 * Bind a validated record to the checks the helper itself knows about:
 * outcomes must be exactly the declared checks followed by the bound
 * supplemental checks, and supplemental evidence must match the bound profile
 * (or be absent for an unbound run). Then decide the verdict independently of
 * the record's self-reported status.
 */
export function assessVerification(
  record: VerificationRecord,
  declared: readonly VerificationCheck[],
  supplemental: ExpectedSupplemental | undefined,
): void {
  const expected = [...declared, ...(supplemental?.checks ?? [])];
  if (expected.length === 0 || record.status === "no_checks" || record.checks.length === 0) {
    throw new PublishError("no_checks", "verification ran no checks");
  }

  if (supplemental === undefined) {
    if (record.supplementalChecks !== undefined || record.supplementalChecksSha256 !== undefined) {
      invalid("unbound run carries supplemental-check evidence");
    }
  } else {
    if (record.supplementalChecks === undefined || record.supplementalChecksSha256 === undefined) {
      throw new PublishError("verify_profile_not_applied", "record has no supplemental-check evidence");
    }
    const names = supplemental.checks.map((check) => check.name);
    if (
      record.supplementalChecksSha256 !== supplemental.sha256 ||
      record.supplementalChecks.length !== names.length ||
      record.supplementalChecks.some((name, i) => name !== names[i])
    ) {
      throw new PublishError("verify_profile_mismatch", "supplemental evidence does not match the bound profile");
    }
  }

  if (record.checks.length !== expected.length) invalid("record outcomes do not match the expected checks");
  expected.forEach((check, i) => {
    const outcome = record.checks[i];
    if (outcome === undefined || outcome.name !== check.name || outcome.command !== check.command) {
      invalid(`outcome ${i} does not match expected check ${check.name}`);
    }
  });

  const failedRequired = expected.some((check, i) => check.required && record.checks[i]?.status !== "passed");
  if (record.status !== "passed" || failedRequired) {
    throw new PublishError("verify_failed", `verification status: ${record.status}`);
  }
}
