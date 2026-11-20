/**
 * One managed member: a relative path plus the digest of the exact
 * bytes the release declares for it. A member's absence from a
 * manifest is represented by omission — there is no null or tombstone
 * entry.
 */
export interface ManifestMember {
  /** Normalized relative path: no leading "/", no ".." segments. */
  readonly path: string;
  /** `"sha256:<64 hex>"` of the member's exact bytes. */
  readonly digest: string;
}

/** The complete set of members a release manages. */
export interface Manifest {
  readonly release: string;
  readonly members: readonly ManifestMember[];
}

/** What kind of entry a path on the managed filesystem is. */
export type EntryKind = "file" | "symlink" | "directory" | "other";

/** One observed entry under the managed root. */
export interface FileEntry {
  readonly path: string;
  readonly kind: EntryKind;
  /** Present only when `kind === "file"`. */
  readonly bytes?: Uint8Array;
}

/**
 * Why an update was refused before any mutation. The validation order
 * is the order listed here: the first matching check wins.
 *
 * - `invalid-manifest`: a manifest entry has a malformed path
 *   (empty, absolute, `.`/`..` segments, duplicate) or a malformed
 *   digest.
 * - `undeclared-extra`: the filesystem holds an entry — of any kind —
 *   declared by neither the old nor the target manifest.
 * - `symlink`: a path declared by either manifest is not a regular
 *   file on disk.
 * - `stale-state`: a member declared by the old manifest is missing,
 *   or its actual bytes do not match the declared digest.
 * - `digest-mismatch`: bytes supplied by the member source for a
 *   target member do not match the declared digest.
 */
export type RefusalReason =
  | "invalid-manifest"
  | "undeclared-extra"
  | "symlink"
  | "stale-state"
  | "digest-mismatch";

/**
 * The recorded result of one update attempt.
 *
 * - `applied`: the filesystem now matches the target manifest exactly.
 * - `refused`: validation rejected the attempt; the filesystem is
 *   untouched.
 * - `rolled-back`: an apply step failed mid-way; every mutation was
 *   undone and the filesystem is byte-identical to the pre-update
 *   state.
 */
export type UpdateStatus = "applied" | "refused" | "rolled-back";

/** The result of one update attempt. */
export interface UpdateReport {
  readonly status: UpdateStatus;
  /** Set only when `status === "refused"`. */
  readonly reason?: RefusalReason;
  /** Sorted paths written by this attempt (empty after rollback). */
  readonly writes: readonly string[];
  /** Sorted paths removed by this attempt (empty after rollback). */
  readonly removals: readonly string[];
}
