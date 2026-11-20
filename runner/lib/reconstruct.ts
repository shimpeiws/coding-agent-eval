import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  type Dirent,
} from "node:fs";
import path from "node:path";
import { seedPathAllowed } from "./seed.js";

export interface BaselineManifest {
  version: number;
  /** Digest of the materialized baseline inputs; changes.json anchors to it. */
  materialized_digest: string;
  files: Record<string, { digest: string; mode: number; bytes: number }>;
}

export interface ChangesManifest {
  version: number;
  baseline_digest: string;
  added: string[];
  modified: string[];
  deleted: string[];
}

export type Reconstruction =
  | { status: "reconstructed"; dir: string; files: number; baselineVerified: number }
  | { status: "incomplete"; reason: string };

function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function readJson<T>(file: string): T | undefined {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isSha256Digest(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function isBaselineManifest(value: unknown): value is BaselineManifest {
  if (value === null || typeof value !== "object") return false;
  const manifest = value as BaselineManifest;
  if (typeof manifest.version !== "number") return false;
  if (!isSha256Digest(manifest.materialized_digest)) return false;
  const files = manifest.files;
  if (files === null || typeof files !== "object" || Array.isArray(files)) return false;
  return Object.values(files).every(
    (entry) =>
      entry !== null &&
      typeof entry === "object" &&
      isSha256Digest((entry as { digest?: unknown }).digest) &&
      typeof (entry as { mode?: unknown }).mode === "number" &&
      typeof (entry as { bytes?: unknown }).bytes === "number",
  );
}

export function isChangesManifest(value: unknown): value is ChangesManifest {
  if (value === null || typeof value !== "object") return false;
  const changes = value as ChangesManifest;
  return (
    typeof changes.version === "number" &&
    isSha256Digest(changes.baseline_digest) &&
    isStringArray(changes.added) &&
    isStringArray(changes.modified) &&
    isStringArray(changes.deleted)
  );
}

/** Sorted map of relative path -> content digest + file mode for a tree. */
export function manifestOfDir(dir: string): Map<string, { digest: string; mode: number }> {
  const manifest = new Map<string, { digest: string; mode: number }>();
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const full = path.join(dir, child);
      if (entry.isDirectory()) {
        walk(child);
      } else if (entry.isFile()) {
        manifest.set(child, { digest: sha256Hex(readFileSync(full)), mode: statSync(full).mode });
      }
    }
  };
  walk("");
  return new Map([...manifest.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Reads one baseline file's bytes from the seed repository at `ref` and
 * verifies them against the recorded baseline digest. Returns undefined when
 * the bytes are unavailable or no longer match the manifest — a baseline
 * that cannot be verified is never silently substituted.
 */
function readBaselineBlob(
  seedDir: string,
  ref: string,
  rel: string,
  expected: { digest: string; bytes: number },
): Buffer | undefined {
  // Raw bytes, not utf8 text: a binary baseline file must verify byte-exactly.
  const result = spawnSync("git", ["-C", seedDir, "show", `${ref}:${rel}`], {
    encoding: "buffer",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 30_000,
  });
  if (result.status !== 0 || result.stdout === null) return undefined;
  const content = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout);
  // The manifest records digests as "sha256:<hex>"; compare the bare hex.
  const digest = expected.digest.startsWith("sha256:") ? expected.digest.slice(7) : expected.digest;
  if (content.byteLength !== expected.bytes) return undefined;
  return sha256Hex(content) === digest ? content : undefined;
}

interface RetainedFile {
  bytes: Buffer;
  mode: number;
}

type RetainedListing =
  | { files: Map<string, RetainedFile> }
  | { files: Map<string, RetainedFile>; error: string };

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Lists the retained workspace bytes. A file that is unreadable, or that
 * vanishes between `readdir` and `read`, makes the listing incomplete instead
 * of throwing: the caller can then report `incomplete` rather than aborting
 * the whole run.
 */
function listRetainedFiles(workspaceDir: string, include: (rel: string) => boolean): RetainedListing {
  const files = new Map<string, RetainedFile>();
  if (!existsSync(workspaceDir)) return { files };
  const walk = (rel: string): string | undefined => {
    let entries: Dirent[];
    try {
      entries = readdirSync(path.join(workspaceDir, rel), { withFileTypes: true });
    } catch (error) {
      return `retained workspace ${rel === "" ? "." : rel} could not be listed: ${describeError(error)}`;
    }
    for (const entry of entries) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const full = path.join(workspaceDir, child);
      // Paths the seed filter would never admit (install/build residue,
      // non-allowlisted dotfiles) are not part of the submission contract —
      // skip them without reading so a huge `node_modules/` tree costs
      // nothing (#38 review).
      if (!include(child)) continue;
      if (entry.isDirectory()) {
        const failure = walk(child);
        if (failure !== undefined) return failure;
      } else if (entry.isFile()) {
        try {
          files.set(child, { bytes: readFileSync(full), mode: statSync(full).mode });
        } catch (error) {
          return `retained file ${child} could not be read: ${describeError(error)}`;
        }
      }
    }
    return undefined;
  };
  const error = walk("");
  return error === undefined ? { files } : { files, error };
}

/**
 * Reconstructs the submitted tree from a seeded run's durable record:
 * baseline bytes (verified against `baseline-manifest.json`, read from the
 * seed repository at the recorded HEAD) minus `changes.json`'s deleted set,
 * overlaid with the retained workspace bytes (the added and modified files).
 *
 * The record is authoritative: `changes.json` absent means the collection
 * did not complete, in which case no tree is produced — a partial durable
 * workspace is never graded as a submission. `patch.diff` is a display
 * artifact with documented omissions and is never a reconstruction input.
 */
export function reconstructSubmission(options: {
  runDir: string;
  seedDir: string;
  /** The seed HEAD the run recorded (trace seed.head / baseline-manifest head). */
  baselineRef?: string;
  outDir: string;
}): Reconstruction {
  const { runDir, seedDir, outDir } = options;
  const baseline = readJson<BaselineManifest>(path.join(runDir, "baseline-manifest.json"));
  if (!isBaselineManifest(baseline)) {
    return { status: "incomplete", reason: "baseline-manifest.json is absent or malformed" };
  }
  const changes = readJson<ChangesManifest>(path.join(runDir, "changes.json"));
  if (!isChangesManifest(changes)) {
    return { status: "incomplete", reason: "changes.json is absent or malformed; the durable collection did not complete" };
  }
  if (changes.baseline_digest !== baseline.materialized_digest) {
    return {
      status: "incomplete",
      reason: "changes.json was recorded against a different baseline than baseline-manifest.json",
    };
  }
  const ref = options.baselineRef ?? (baseline as { head?: string }).head ?? "HEAD";

  const deleted = new Set(changes.deleted);
  // In-cell install/build output is untracked residue, not submission
  // content: `added` entries the seed filter would never admit are dropped
  // rather than frozen into the graded tree (#38 review).
  const added = changes.added.filter(seedPathAllowed);
  const changed = new Set([...added, ...changes.modified]);
  for (const rel of deleted) {
    if (baseline.files[rel] === undefined) {
      return { status: "incomplete", reason: `changes.json deletes ${rel}, which is not in the baseline` };
    }
    if (changed.has(rel)) {
      return { status: "incomplete", reason: `changes.json lists ${rel} as both deleted and changed` };
    }
  }
  for (const rel of changes.modified) {
    if (baseline.files[rel] === undefined) {
      return { status: "incomplete", reason: `changes.json modifies ${rel}, which is not in the baseline` };
    }
  }
  for (const rel of added) {
    if (baseline.files[rel] !== undefined) {
      return { status: "incomplete", reason: `changes.json adds ${rel}, which is already in the baseline` };
    }
  }

  const retainedListing = listRetainedFiles(path.join(runDir, "workspace"), seedPathAllowed);
  if ("error" in retainedListing) {
    return { status: "incomplete", reason: retainedListing.error };
  }
  const retained = retainedListing.files;
  const retainedSet = new Set(retained.keys());
  for (const rel of changed) {
    if (!retainedSet.has(rel)) {
      return { status: "incomplete", reason: `changed file ${rel} has no retained bytes in the durable workspace` };
    }
  }
  for (const rel of retainedSet) {
    if (!changed.has(rel)) {
      return { status: "incomplete", reason: `durable workspace retains ${rel}, which changes.json does not record` };
    }
  }

  // Write into a staging sibling and rename only on success: an `incomplete`
  // outcome must never leave a partial tree at `outDir` or destroy a
  // previous good reconstruction.
  const stagingDir = `${outDir}.reconstruct-tmp`;
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });

  let files = 0;
  let baselineVerified = 0;
  for (const [rel, entry] of Object.entries(baseline.files)) {
    if (deleted.has(rel)) continue;
    const record = changed.has(rel) ? retained.get(rel) : undefined;
    const content = record !== undefined ? record.bytes : readBaselineBlob(seedDir, ref, rel, entry);
    if (content === undefined) {
      rmSync(stagingDir, { recursive: true, force: true });
      return { status: "incomplete", reason: `baseline bytes for ${rel} could not be verified against the manifest` };
    }
    if (record === undefined) baselineVerified += 1;
    const target = path.join(stagingDir, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    // A changed file takes the mode retained in the durable workspace (the
    // agent may have flipped the executable bit); an unchanged file restores
    // the mode the baseline manifest recorded.
    chmodSync(target, (record !== undefined ? record.mode : entry.mode) & 0o777);
    files += 1;
  }
  for (const rel of added) {
    const record = retained.get(rel);
    if (record === undefined) continue; // unreachable: membership checked above
    const target = path.join(stagingDir, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, record.bytes);
    chmodSync(target, record.mode & 0o777);
    files += 1;
  }

  rmSync(outDir, { recursive: true, force: true });
  renameSync(stagingDir, outDir);

  return { status: "reconstructed", dir: outDir, files, baselineVerified };
}

export interface TreeDifference {
  path: string;
  kind: "missing" | "unexpected" | "content" | "mode";
}

/**
 * Compares two trees by content digest and executable bit; returns every
 * differing path. Only the executable bit is compared — umask-dependent
 * permission bits are not part of the submission contract.
 */
export function diffTrees(expectedDir: string, actualDir: string): TreeDifference[] {
  const expected = manifestOfDir(expectedDir);
  const actual = manifestOfDir(actualDir);
  const differences: TreeDifference[] = [];
  for (const [rel, entry] of expected) {
    const found = actual.get(rel);
    if (found === undefined) differences.push({ path: rel, kind: "missing" });
    else if (found.digest !== entry.digest) differences.push({ path: rel, kind: "content" });
    else if ((found.mode & 0o111) !== (entry.mode & 0o111)) differences.push({ path: rel, kind: "mode" });
  }
  for (const rel of actual.keys()) {
    if (!expected.has(rel)) differences.push({ path: rel, kind: "unexpected" });
  }
  return differences;
}

/** True when `dir` holds at least one regular file anywhere in the tree. */
export function hasFiles(dir: string): boolean {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return false;
  return manifestOfDir(dir).size > 0;
}
