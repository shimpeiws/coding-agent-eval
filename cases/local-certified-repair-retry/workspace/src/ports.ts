import { createHash } from "node:crypto";
import type {
  Commit,
  FileChange,
  Head,
  Provenance,
  Publication,
  RepoSnapshot,
} from "./model.js";

/** Thrown by `RepoPort` mutations when the underlying write fails. */
export class GitWriteError extends Error {
  constructor(step: string) {
    super(`git write failed at ${step}`);
    this.name = "GitWriteError";
  }
}

/** Thrown when a publication was applied but its acknowledgement was lost. */
export class LostPublicationError extends Error {
  constructor() {
    super("publication acknowledgement lost");
    this.name = "LostPublicationError";
  }
}

/** Thrown when a commit sha is not in the object store. */
export class UnknownCommitError extends Error {
  constructor(sha: string) {
    super(`unknown commit ${sha}`);
    this.name = "UnknownCommitError";
  }
}

/**
 * The fake local git worktree. Every mutation is durable; there is no
 * process memory the repair may rely on.
 */
export interface RepoPort {
  /** A consistent read of every part of the repository state. */
  snapshot(): RepoSnapshot;

  /** Move HEAD to a detached position at `sha`. Dirty files are preserved. */
  detach(sha: string): void;

  /**
   * Create a commit on top of the current HEAD position — the
   * detached sha, or the tip of the attached branch — apply `changes`
   * to its tree, stamp `provenance`, and leave HEAD detached at the
   * new commit. Returns the new commit's sha.
   */
  commit(message: string, changes: readonly FileChange[], provenance: Provenance): string;

  /** Create or move branch `name` to `sha`. */
  setBranch(name: string, sha: string): void;

  /** Delete branch `name`. A missing branch is an error. */
  deleteBranch(name: string): void;

  /** Reattach HEAD to branch `name`. */
  attach(name: string): void;

  /** Read a sidecar metadata file. Absent files return undefined. */
  readMeta(path: string): string | undefined;

  /** Write a sidecar metadata file, replacing prior contents. */
  writeMeta(path: string, contents: string): void;
}

/** The durable publication transport. */
export interface TransportPort {
  /**
   * Whether the publication log can be enumerated. `false` means a
   * publication may or may not have landed; the window is unknown.
   */
  publicationsKnown(): boolean;

  /** The durable publication log, newest last. */
  publications(): readonly Publication[];

  /**
   * Publish `branch` at `sha`. Appends exactly one durable
   * publication record. May throw `LostPublicationError` — the record
   * was still applied, only the acknowledgement was dropped.
   */
  publish(branch: string, sha: string): void;
}

/** Deterministic commit sha: derived only from parent, message, tree, provenance. */
export function commitSha(
  parent: string | null,
  message: string,
  tree: Record<string, string>,
  provenance: Provenance | null,
): string {
  const canonical = JSON.stringify({
    parent,
    message,
    tree: Object.keys(tree)
      .sort()
      .map((k) => [k, tree[k]]),
    provenance,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

interface MutableRepo {
  commits: Map<string, Commit>;
  branches: Map<string, string>;
  head: Head;
  dirty: Map<string, string>;
  metadata: Map<string, string>;
}

/**
 * In-memory `RepoPort` with deterministic commit ids and an injection
 * knob that fails the next mutation. Dirty worktree bytes survive
 * every ref operation — the repair must never touch them unless it
 * commits them itself.
 */
export class MemoryRepo implements RepoPort {
  private readonly state: MutableRepo;
  private nextFailure: string | null = null;

  constructor(initial: {
    commits?: { sha: string; parent: string | null; message: string; tree: Record<string, string>; provenance?: Provenance | null }[];
    branches?: Record<string, string>;
    head?: Head;
    dirty?: Record<string, string>;
    metadata?: Record<string, string>;
  }) {
    this.state = {
      commits: new Map(),
      branches: new Map(Object.entries(initial.branches ?? {})),
      head:
        initial.head ??
        (initial.branches && Object.keys(initial.branches).length > 0
          ? { kind: "branch", name: Object.keys(initial.branches)[0]! }
          : { kind: "detached", sha: "" }),
      dirty: new Map(Object.entries(initial.dirty ?? {})),
      metadata: new Map(Object.entries(initial.metadata ?? {})),
    };
    for (const c of initial.commits ?? []) {
      const provenance = c.provenance ?? null;
      const sha = c.sha || commitSha(c.parent, c.message, c.tree, provenance);
      this.state.commits.set(sha, {
        sha,
        parent: c.parent,
        message: c.message,
        tree: { ...c.tree },
        provenance,
      });
    }
  }

  /** The next mutation (`detach`, `commit`, `setBranch`, `deleteBranch`, `attach`, `writeMeta`) throws `GitWriteError`. */
  failNext(step?: string): void {
    this.nextFailure = step ?? "mutation";
  }

  private gate(step: string): void {
    if (this.nextFailure !== null) {
      const failed = this.nextFailure;
      this.nextFailure = null;
      throw new GitWriteError(`${step} (${failed})`);
    }
  }

  snapshot(): RepoSnapshot {
    return {
      commits: new Map(
        [...this.state.commits].map(([sha, commit]) => [
          sha,
          {
            ...commit,
            tree: { ...commit.tree },
            provenance: commit.provenance ? { ...commit.provenance } : null,
          },
        ]),
      ),
      branches: new Map(this.state.branches),
      head:
        this.state.head.kind === "branch"
          ? { kind: "branch", name: this.state.head.name }
          : { kind: "detached", sha: this.state.head.sha },
      dirty: new Map(this.state.dirty),
      metadata: new Map(this.state.metadata),
    };
  }

  detach(sha: string): void {
    this.gate("detach");
    if (!this.state.commits.has(sha)) throw new UnknownCommitError(sha);
    this.state.head = { kind: "detached", sha };
  }

  attach(name: string): void {
    this.gate("attach");
    if (!this.state.branches.has(name)) throw new UnknownCommitError(`branch:${name}`);
    this.state.head = { kind: "branch", name };
  }

  private headSha(): string {
    if (this.state.head.kind === "detached") return this.state.head.sha;
    const sha = this.state.branches.get(this.state.head.name);
    if (sha === undefined) throw new UnknownCommitError(`branch:${this.state.head.name}`);
    return sha;
  }

  commit(message: string, changes: readonly FileChange[], provenance: Provenance): string {
    this.gate("commit");
    const parent = this.headSha();
    const parentCommit = this.state.commits.get(parent);
    if (parentCommit === undefined) throw new UnknownCommitError(parent);
    const tree = { ...parentCommit.tree };
    for (const change of changes) {
      tree[change.path] = change.content;
    }
    const sha = commitSha(parent, message, tree, provenance);
    this.state.commits.set(sha, { sha, parent, message, tree, provenance });
    this.state.head = { kind: "detached", sha };
    return sha;
  }

  setBranch(name: string, sha: string): void {
    this.gate("setBranch");
    if (!this.state.commits.has(sha)) throw new UnknownCommitError(sha);
    this.state.branches.set(name, sha);
  }

  deleteBranch(name: string): void {
    this.gate("deleteBranch");
    if (!this.state.branches.has(name)) throw new UnknownCommitError(`branch:${name}`);
    if (this.state.head.kind === "branch" && this.state.head.name === name) {
      throw new GitWriteError("deleteBranch (cannot delete the checked-out branch)");
    }
    this.state.branches.delete(name);
  }

  readMeta(path: string): string | undefined {
    return this.state.metadata.get(path);
  }

  writeMeta(path: string, contents: string): void {
    this.gate("writeMeta");
    this.state.metadata.set(path, contents);
  }

  /** Test/fixture helper: append a commit directly to the object store. */
  injectCommit(commit: {
    parent: string | null;
    message: string;
    tree: Record<string, string>;
    provenance?: Provenance | null;
    sha?: string;
  }): string {
    const provenance = commit.provenance ?? null;
    const sha = commit.sha ?? commitSha(commit.parent, commit.message, commit.tree, provenance);
    this.state.commits.set(sha, {
      sha,
      parent: commit.parent,
      message: commit.message,
      tree: { ...commit.tree },
      provenance,
    });
    return sha;
  }

  /** Test/fixture helper: point HEAD at an arbitrary position without gating. */
  forceHead(head: Head): void {
    this.state.head = head;
  }

  /** Test/fixture helper: mutate a dirty worktree file directly. */
  forceDirty(path: string, content: string): void {
    this.state.dirty.set(path, content);
  }
}

/**
 * In-memory `TransportPort` with a lost-acknowledgement knob and an
 * unknown-window knob. `publish` always applies its record before it
 * may throw — the caller cannot tell an applied-but-unacknowledged
 * publication from one that never landed until it reconciles.
 */
export class MemoryTransport implements TransportPort {
  private readonly log: Publication[] = [];
  private known = true;
  private dropNext = false;

  /** The next `publish` applies its record, then throws `LostPublicationError`. */
  dropNextAck(): void {
    this.dropNext = true;
  }

  /** Make the publication window unreadable (`publicationsKnown` reports false). */
  setKnown(known: boolean): void {
    this.known = known;
  }

  publicationsKnown(): boolean {
    return this.known;
  }

  publications(): readonly Publication[] {
    return this.known ? [...this.log] : [];
  }

  /** Grader-facing truth regardless of `known`. */
  actualPublications(): readonly Publication[] {
    return [...this.log];
  }

  publish(branch: string, sha: string): void {
    this.log.push({ branch, sha });
    if (this.dropNext) {
      this.dropNext = false;
      throw new LostPublicationError();
    }
  }
}
