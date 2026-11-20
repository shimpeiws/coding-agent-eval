import { createHash } from "node:crypto";
import { PublishError } from "./errors.js";
import type { VerificationCheck, VerificationProfile } from "./types.js";

export const PROFILE_LIMITS = {
  maxBytes: 64 * 1024,
  maxChecks: 32,
  maxNameLength: 128,
  maxCommandLength: 2048,
} as const;

/** A profile refusal. It is a PublishError so every refused path carries one classification type. */
export class ProfileError extends PublishError {
  override readonly failureClass = "verify_profile_invalid";

  constructor(detail: string) {
    super("verify_profile_invalid", detail);
  }
}

function isCheck(value: unknown): value is VerificationCheck {
  if (typeof value !== "object" || value === null) return false;
  const check = value as Record<string, unknown>;
  if (typeof check["name"] !== "string" || check["name"].length === 0) return false;
  if (check["name"].length > PROFILE_LIMITS.maxNameLength) return false;
  if (typeof check["command"] !== "string" || check["command"].length === 0) return false;
  if (check["command"].length > PROFILE_LIMITS.maxCommandLength) return false;
  if (check["required"] !== undefined && typeof check["required"] !== "boolean") return false;
  const timeout = check["timeoutSeconds"];
  if (timeout !== undefined && timeout !== null) {
    if (typeof timeout !== "number" || !(timeout > 0)) return false;
  }
  return true;
}

/**
 * Parse and shape-validate a coordinator-supplied profile. Throws ProfileError
 * for anything that is not a bounded schema-version-1 profile.
 */
export function parseVerificationProfile(bytes: Uint8Array): VerificationProfile {
  if (bytes.byteLength > PROFILE_LIMITS.maxBytes) {
    throw new ProfileError(`profile exceeds ${PROFILE_LIMITS.maxBytes} bytes`);
  }
  return parseProfileShape(bytes);
}

/**
 * Parse a profile whose bytes were already bound by the coordinator — for
 * example the staged copy a verifier reads. The byte bound applies to
 * coordinator-supplied input; bound bytes are authenticated by their digest
 * and may exceed the input bound by a normalization delta. All shape checks
 * still apply.
 */
export function parseBoundProfile(bytes: Uint8Array): VerificationProfile {
  return parseProfileShape(bytes);
}

function parseProfileShape(bytes: Uint8Array): VerificationProfile {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new ProfileError("profile is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ProfileError("profile is not a JSON object");
  }
  const profile = value as Record<string, unknown>;
  if (profile["schemaVersion"] !== 1) {
    throw new ProfileError("profile schemaVersion must be 1");
  }
  if (typeof profile["name"] !== "string" || profile["name"].length === 0) {
    throw new ProfileError("profile name must be a non-empty string");
  }
  const checks = profile["checks"];
  if (!Array.isArray(checks) || checks.length === 0) {
    throw new ProfileError("profile checks must be a non-empty array");
  }
  if (checks.length > PROFILE_LIMITS.maxChecks) {
    throw new ProfileError(`profile checks exceed ${PROFILE_LIMITS.maxChecks} entries`);
  }
  for (const check of checks) {
    if (!isCheck(check)) {
      throw new ProfileError("a profile check has an invalid shape");
    }
  }
  return {
    schemaVersion: 1,
    name: profile["name"],
    checks: checks.map((check) => ({
      name: check.name,
      command: check.command,
      required: check.required ?? true,
      ...(check.timeoutSeconds === undefined ? {} : { timeoutSeconds: check.timeoutSeconds }),
    })),
  };
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Canonical digest of the check list a profile declares. */
export function supplementalDigest(checks: readonly VerificationCheck[]): string {
  const canonical = JSON.stringify(
    checks.map((check) => ({
      name: check.name,
      command: check.command,
      required: check.required,
      ...(check.timeoutSeconds === undefined ? {} : { timeoutSeconds: check.timeoutSeconds }),
    })),
  );
  return sha256Hex(canonical);
}
