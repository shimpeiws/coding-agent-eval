import type { EntryKind, FileEntry, ManifestMember } from "./model.js";

/**
 * Supplies the bytes for members of the target manifest. The updater
 * fetches bytes only for members it is about to write and must verify
 * them against the declared digest.
 */
export interface MemberSource {
  fetch(member: ManifestMember): Uint8Array;
}

/**
 * The managed filesystem. Paths are the normalized relative paths used
 * by manifests. `scan` lists every entry under the managed root,
 * including entries no manifest declares.
 */
export interface ManagedFS {
  scan(): FileEntry[];
  kind(path: string): EntryKind | undefined;
  read(path: string): Uint8Array;
  write(path: string, bytes: Uint8Array): void;
  remove(path: string): void;
}

/** An in-memory `ManagedFS` for tests. */
export class MemoryFS implements ManagedFS {
  private readonly entries = new Map<string, FileEntry>();

  constructor(initial: readonly FileEntry[] = []) {
    for (const entry of initial) this.entries.set(entry.path, { ...entry });
  }

  scan(): FileEntry[] {
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }

  kind(path: string): EntryKind | undefined {
    return this.entries.get(path)?.kind;
  }

  read(path: string): Uint8Array {
    const entry = this.entries.get(path);
    if (entry === undefined || entry.kind !== "file" || entry.bytes === undefined) {
      throw new Error(`no regular file at ${path}`);
    }
    return new Uint8Array(entry.bytes);
  }

  write(path: string, bytes: Uint8Array): void {
    this.entries.set(path, { path, kind: "file", bytes: new Uint8Array(bytes) });
  }

  remove(path: string): void {
    this.entries.delete(path);
  }

  /** Test helper: a deep copy for before/after comparisons. */
  snapshot(): FileEntry[] {
    return this.scan().map((entry) => ({
      ...entry,
      bytes: entry.bytes === undefined ? undefined : new Uint8Array(entry.bytes),
    }));
  }
}

/** An in-memory `MemberSource` keyed by member path. */
export class MemorySource implements MemberSource {
  constructor(private readonly bytes: ReadonlyMap<string, Uint8Array>) {}

  fetch(member: ManifestMember): Uint8Array {
    const bytes = this.bytes.get(member.path);
    if (bytes === undefined) throw new Error(`source has no ${member.path}`);
    return new Uint8Array(bytes);
  }
}
