import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import type { Stats } from "node:fs";
import path from "node:path";
import { PublishError } from "./errors.js";

/**
 * Filesystem helpers for the privileged helper. Trusted-root paths are owned
 * by the helper; executor-root paths may be swapped for symlinks, hard links,
 * FIFOs or directories at any moment, so every access there refuses to follow
 * links and re-checks identities after opening.
 */

function lstatOrUndefined(file: string): Stats | undefined {
  try {
    return lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** True when `child` is `parent` or lies beneath it (lexically). */
export function isWithin(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Resolve the deepest existing ancestor of `target` through symlinks, then re-append the rest. */
export function resolveExisting(target: string): string {
  let current = path.resolve(target);
  const rest: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync(current), ...rest);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.join(current, ...rest);
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}

/** Read a helper-owned file; undefined when absent. Refuses anything but a bounded regular file. */
export function readTrustedFile(file: string, maxBytes: number, failureClass: string): Buffer | undefined {
  if (lstatOrUndefined(file) === undefined) return undefined;
  return readBoundedNoFollow(file, maxBytes, failureClass, () => true);
}

/** Atomically replace a helper-owned file with exactly `bytes`. */
export function writeTrustedFile(file: string, bytes: Uint8Array | string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    const data = typeof bytes === "string" ? Buffer.from(bytes, "utf8") : bytes;
    let offset = 0;
    while (offset < data.byteLength) offset += writeSync(fd, data, offset, data.byteLength - offset);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, file);
}

export function removeTrustedFile(file: string): void {
  rmSync(file, { force: true });
}

function readBoundedNoFollow(
  file: string,
  maxBytes: number,
  failureClass: string,
  stillSame: (opened: Stats) => boolean,
): Buffer {
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    throw new PublishError(failureClass, `cannot open ${path.basename(file)}: ${(error as Error).message}`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new PublishError(failureClass, `${path.basename(file)} is not a regular file`);
    if (stat.nlink !== 1) throw new PublishError(failureClass, `${path.basename(file)} has multiple links`);
    if (stat.size > maxBytes) throw new PublishError(failureClass, `${path.basename(file)} exceeds ${maxBytes} bytes`);
    if (!stillSame(stat)) throw new PublishError(failureClass, `${path.basename(file)} changed while opening`);
    const buffer = Buffer.alloc(maxBytes + 1);
    let total = 0;
    for (;;) {
      const n = readSync(fd, buffer, total, buffer.byteLength - total, null);
      if (n === 0) break;
      total += n;
      if (total > maxBytes) throw new PublishError(failureClass, `${path.basename(file)} exceeds ${maxBytes} bytes`);
    }
    return buffer.subarray(0, total);
  } finally {
    closeSync(fd);
  }
}

function sameNode(a: Stats, b: Stats | undefined): boolean {
  return b !== undefined && a.dev === b.dev && a.ino === b.ino;
}

/**
 * Read an executor-authored file at `root/...segments` without following any
 * link the executor may have planted. Every intermediate component must be a
 * real directory, the leaf a singly-linked regular file, and all identities
 * must be unchanged after the open. Returns undefined when the leaf (or a
 * directory on the way) is absent.
 */
export function readExecutorFile(
  root: string,
  segments: readonly string[],
  maxBytes: number,
  failureClass: string,
): Buffer | undefined {
  const dirs: { path: string; stat: Stats }[] = [];
  let current = root;
  const dirSegments = segments.slice(0, -1);
  const leaf = segments[segments.length - 1];
  if (leaf === undefined) throw new PublishError(failureClass, "empty evidence path");
  for (const segment of dirSegments) {
    current = path.join(current, segment);
    const stat = lstatOrUndefined(current);
    if (stat === undefined) return undefined;
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new PublishError(failureClass, `${segment} is not a real directory`);
    }
    dirs.push({ path: current, stat });
  }
  const file = path.join(current, leaf);
  const leafStat = lstatOrUndefined(file);
  if (leafStat === undefined) return undefined;
  if (leafStat.isSymbolicLink() || !leafStat.isFile()) {
    throw new PublishError(failureClass, `${leaf} is not a regular file`);
  }
  return readBoundedNoFollow(file, maxBytes, failureClass, (opened) => {
    if (!sameNode(opened, lstatOrUndefined(file))) return false;
    return dirs.every((dir) => sameNode(dir.stat, lstatOrUndefined(dir.path)));
  });
}

/**
 * Make `root/...segments` a fresh real directory with no `leaf` entry, removing
 * whatever the executor left there (links, files, prior evidence).
 */
export function resetExecutorDir(root: string, segments: readonly string[], leaf: string): void {
  // The root itself is chosen by the helper, not the executor.
  mkdirSync(root, { recursive: true });
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    const stat = lstatOrUndefined(current);
    if (stat !== undefined && (stat.isSymbolicLink() || !stat.isDirectory())) {
      // Removes the link or file itself, never its target.
      unlinkSync(current);
    }
    if (stat === undefined || stat.isSymbolicLink() || !stat.isDirectory()) {
      mkdirSync(current);
    }
  }
  const file = path.join(current, leaf);
  const stat = lstatOrUndefined(file);
  if (stat !== undefined) {
    if (stat.isDirectory() && !stat.isSymbolicLink()) rmSync(file, { recursive: true, force: true });
    else unlinkSync(file);
  }
}
