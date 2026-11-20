import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";
import type { CheckOutcome, VerificationRecord } from "./types.js";

export const EVIDENCE_LIMITS = {
  maxRecordBytes: 256 * 1024,
  maxChecks: 256,
  maxStringLength: 16 * 1024,
} as const;

export const SHA256_HEX = /^[0-9a-f]{64}$/;

const RECORD_STATUSES: ReadonlySet<string> = new Set(["passed", "failed", "no_checks"]);
const OUTCOME_STATUSES: ReadonlySet<string> = new Set(["passed", "failed", "skipped", "timed_out"]);
const RECORD_KEYS: ReadonlySet<string> = new Set(["status", "checks", "supplementalChecks", "supplementalChecksSha256"]);
const OUTCOME_KEYS: ReadonlySet<string> = new Set(["name", "command", "status", "exitCode", "durationMs"]);

function invalid(detail: string): never {
  throw new PublishError("evidence_invalid", detail);
}

function unsafe(detail: string): never {
  throw new PublishError("evidence_unsafe_path", detail);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, what: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) invalid(`${what} has unexpected field ${JSON.stringify(key.slice(0, 64))}`);
  }
}

function boundedString(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > EVIDENCE_LIMITS.maxStringLength) {
    invalid(`${what} must be a non-empty bounded string`);
  }
  return value;
}

function parseOutcome(value: unknown, index: number): CheckOutcome {
  const what = `checks[${index}]`;
  if (!isObject(value)) invalid(`${what} is not an object`);
  onlyKeys(value, OUTCOME_KEYS, what);
  const status = value["status"];
  if (typeof status !== "string" || !OUTCOME_STATUSES.has(status)) invalid(`${what}.status is invalid`);
  const exitCode = value["exitCode"];
  if (exitCode !== null && !Number.isSafeInteger(exitCode)) invalid(`${what}.exitCode is invalid`);
  const durationMs = value["durationMs"];
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
    invalid(`${what}.durationMs is invalid`);
  }
  return {
    name: boundedString(value["name"], `${what}.name`),
    command: boundedString(value["command"], `${what}.command`),
    status: status as CheckOutcome["status"],
    exitCode: exitCode as number | null,
    durationMs,
  };
}

/**
 * Shape-validate and size-bound a verification record. The record is
 * worker-authored, so anything outside the schema is refused rather than
 * passed through.
 */
export function parseVerificationRecord(bytes: Uint8Array): VerificationRecord {
  if (bytes.byteLength > EVIDENCE_LIMITS.maxRecordBytes) {
    throw new PublishError("evidence_too_large", `verification record exceeds ${EVIDENCE_LIMITS.maxRecordBytes} bytes`);
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    invalid("verification record is not valid UTF-8 JSON");
  }
  if (!isObject(value)) invalid("verification record is not a JSON object");
  onlyKeys(value, RECORD_KEYS, "verification record");

  const status = value["status"];
  if (typeof status !== "string" || !RECORD_STATUSES.has(status)) invalid("verification status is invalid");
  const checks = value["checks"];
  if (!Array.isArray(checks) || checks.length > EVIDENCE_LIMITS.maxChecks) {
    invalid("verification checks must be a bounded array");
  }
  const record: VerificationRecord = {
    status: status as VerificationRecord["status"],
    checks: checks.map(parseOutcome),
  };

  const names = value["supplementalChecks"];
  const digest = value["supplementalChecksSha256"];
  if ((names === undefined) !== (digest === undefined)) {
    invalid("supplementalChecks and supplementalChecksSha256 must appear together");
  }
  if (names !== undefined) {
    if (!Array.isArray(names) || names.length === 0 || names.length > EVIDENCE_LIMITS.maxChecks) {
      invalid("supplementalChecks must be a non-empty bounded array");
    }
    record.supplementalChecks = names.map((name, index) => boundedString(name, `supplementalChecks[${index}]`));
    if (typeof digest !== "string" || !SHA256_HEX.test(digest)) invalid("supplementalChecksSha256 is invalid");
    record.supplementalChecksSha256 = digest;
  }
  return record;
}

function errno(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/**
 * Read a worker-authored file below `root` without following any directory
 * entry the executor controls: every intermediate component must be a real
 * directory, the final component is opened with O_NOFOLLOW, hard links are
 * refused, and the opened inode is re-checked against the path afterwards so
 * a swapped component is detected. Returns undefined when the file is absent.
 */
export function readExecutorFile(root: string, components: readonly string[], maxBytes: number): Uint8Array | undefined {
  const leaf = components[components.length - 1];
  if (leaf === undefined) unsafe("no file component");
  const dirs: { path: string; dev: number; ino: number }[] = [];
  let current = root;
  for (const component of components.slice(0, -1)) {
    current = path.join(current, component);
    let stat;
    try {
      stat = lstatSync(current);
    } catch (error) {
      if (errno(error) === "ENOENT") return undefined;
      unsafe(`cannot inspect ${component}`);
    }
    if (!stat.isDirectory()) unsafe(`${component} is not a real directory`);
    dirs.push({ path: current, dev: stat.dev, ino: stat.ino });
  }

  const file = path.join(current, leaf);
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (errno(error) === "ENOENT") return undefined;
    unsafe(`cannot open ${leaf} without following links (${errno(error) ?? "error"})`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) unsafe(`${leaf} is not a regular file`);
    if (stat.nlink !== 1) unsafe(`${leaf} has ${stat.nlink} links`);
    if (stat.size > maxBytes) {
      throw new PublishError("evidence_too_large", `${leaf} exceeds ${maxBytes} bytes`);
    }
    const buffer = Buffer.alloc(maxBytes + 1);
    let total = 0;
    for (;;) {
      const read = readSync(fd, buffer, total, buffer.length - total, null);
      if (read === 0) break;
      total += read;
      if (total > maxBytes) {
        throw new PublishError("evidence_too_large", `${leaf} exceeds ${maxBytes} bytes`);
      }
    }

    for (const dir of dirs) {
      const again = lstatSync(dir.path, { throwIfNoEntry: false });
      if (again === undefined || !again.isDirectory() || again.dev !== dir.dev || again.ino !== dir.ino) {
        unsafe(`${path.basename(dir.path)} changed while reading`);
      }
    }
    const again = lstatSync(file, { throwIfNoEntry: false });
    if (again === undefined || again.dev !== stat.dev || again.ino !== stat.ino) {
      unsafe(`${leaf} changed while reading`);
    }
    return Uint8Array.from(buffer.subarray(0, total));
  } finally {
    closeSync(fd);
  }
}
