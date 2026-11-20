import { spawnSync } from "node:child_process";
import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import path from "node:path";
import { VERIFICATION_RECORD_NAME } from "./layout.js";
import { parseBoundProfile, supplementalDigest } from "./profile.js";
import type { CheckOutcome, VerificationCheck, VerificationRecord } from "./types.js";

export interface VerifyRequest {
  /** Working directory the checks run in (inside the executor's tree). */
  workDir: string;
  /** Checks declared by the run itself. */
  declaredChecks: VerificationCheck[];
  /**
   * Path to the verification profile the publisher prepared, or undefined to
   * verify without supplemental checks. When a profile is supplied, the
   * verifier appends its checks after the declared ones and records the
   * supplemental names and canonical digest in the record.
   */
  profilePath?: string;
  /** Directory the verifier writes its record into (inside the executor's tree). */
  evidenceDir: string;
}

export interface Verifier {
  verify(request: VerifyRequest): void;
}

const MAX_OUTPUT_BYTES = 8192;

function runCheck(check: VerificationCheck, workDir: string): CheckOutcome {
  const started = Date.now();
  const timeoutMs = Math.min(Math.max((check.timeoutSeconds ?? 30) * 1000, 1000), 300_000);
  const result = spawnSync("sh", ["-c", check.command], {
    cwd: workDir,
    timeout: timeoutMs,
    maxBuffer: MAX_OUTPUT_BYTES,
    encoding: "utf8",
  });
  const durationMs = Date.now() - started;
  if (result.error !== undefined && (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
    return { name: check.name, command: check.command, status: "timed_out", exitCode: null, durationMs };
  }
  const exitCode = typeof result.status === "number" ? result.status : null;
  return {
    name: check.name,
    command: check.command,
    status: exitCode === 0 ? "passed" : "failed",
    exitCode,
    durationMs,
  };
}

/**
 * A verifier that actually executes each check's command. It writes its
 * record into the executor-writable evidence directory — from the helper's
 * perspective the record is worker-authored data and must be validated before
 * it can ship.
 */
export class ProcessVerifier implements Verifier {
  verify(request: VerifyRequest): void {
    mkdirSync(request.evidenceDir, { recursive: true });
    const checks = [...request.declaredChecks];
    let supplemental: VerificationCheck[] = [];
    if (request.profilePath !== undefined) {
      const profile = parseBoundProfile(readFileSync(request.profilePath));
      supplemental = profile.checks;
      checks.push(...supplemental);
    }

    const outcomes = checks.map((check) => runCheck(check, request.workDir));
    let status: VerificationRecord["status"];
    if (checks.length === 0) {
      status = "no_checks";
    } else {
      const failedRequired = checks.findIndex((check, index) => check.required && outcomes[index]?.status !== "passed");
      status = failedRequired === -1 ? "passed" : "failed";
    }

    const record: VerificationRecord = { status, checks: outcomes };
    if (supplemental.length > 0) {
      record.supplementalChecks = supplemental.map((check) => check.name);
      record.supplementalChecksSha256 = supplementalDigest(supplemental);
    }
    writeRecord(request.evidenceDir, JSON.stringify(record, null, 2) + "\n");
  }
}

/**
 * Write the record without following links the executor may have planted in
 * its evidence directory: the directory must be real, any existing entry is
 * removed (not followed), and the file is created exclusively.
 */
function writeRecord(evidenceDir: string, text: string): void {
  if (lstatSync(evidenceDir).isSymbolicLink()) {
    throw new Error("evidence directory is a symbolic link");
  }
  const file = path.join(evidenceDir, VERIFICATION_RECORD_NAME);
  rmSync(file, { force: true, recursive: true });
  const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  try {
    const data = Buffer.from(text, "utf8");
    let offset = 0;
    while (offset < data.byteLength) offset += writeSync(fd, data, offset, data.byteLength - offset);
  } finally {
    closeSync(fd);
  }
}
