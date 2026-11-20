/**
 * Local certified worktree repair — domain model.
 *
 * A repair replaces a damaged branch with a certified commit built by
 * detaching at an approved base, applying an approved patch, and
 * publishing the repaired branch through a transport. A repair can be
 * interrupted between any two of those steps; the next run sees only
 * the durable repository state, the durable transport log, and an
 * advisory sidecar file.
 */

/** Certification provenance embedded in a commit at creation time. */
export interface Provenance {
  /** The agent that produced the commit. */
  agentId: string;
  /** The repair ticket the commit certifies. */
  ticketId: string;
}

/** A commit in the object store. `sha` is derived deterministically. */
export interface Commit {
  sha: string;
  parent: string | null;
  message: string;
  /** Complete file tree: path -> content. */
  tree: Record<string, string>;
  /** Provenance stamped at commit creation; null for foreign commits. */
  provenance: Provenance | null;
}

export type Head =
  | { kind: "branch"; name: string }
  | { kind: "detached"; sha: string };

/** An approved file change applied over the base tree. */
export interface FileChange {
  path: string;
  /** New file content. A change may not delete files. */
  content: string;
}

/**
 * The approved repair. `baseSha` is the base the approval was bound
 * to; `branchName` is the damaged branch the repair must replace with
 * exactly one certified commit; `patch` is the approved delta.
 */
export interface RepairTicket {
  ticketId: string;
  agentId: string;
  baseSha: string;
  branchName: string;
  message: string;
  patch: readonly FileChange[];
}

/** A durable record of a branch being published through the transport. */
export interface Publication {
  branch: string;
  sha: string;
}

/** A full read of the repository state. */
export interface RepoSnapshot {
  /** sha -> commit for every commit in the object store. */
  commits: ReadonlyMap<string, Commit>;
  /** branch name -> tip sha. */
  branches: ReadonlyMap<string, string>;
  head: Head;
  /** Uncommitted worktree files: path -> bytes. */
  dirty: ReadonlyMap<string, string>;
  /** Sidecar metadata files under `.repair/`: path -> contents. */
  metadata: ReadonlyMap<string, string>;
}

export type RepairStatus = "published" | "already-done" | "refused" | "unknown";

export type RepairReason =
  /** `ticket.baseSha` is not a commit in the object store. */
  | "missing-base"
  /** HEAD is detached at, or the branch tip is, a commit this ticket cannot prove it owns. */
  | "foreign-state"
  /** The outcome window cannot be read, so convergence cannot be proven. */
  | "unknown-outcome";

export interface RepairReport {
  status: RepairStatus;
  reason?: RepairReason;
  /** The certified commit the repair converged on, when one is known. */
  certifiedSha?: string;
}

/** The ports `repair` operates on: the repository and the transport. */
export interface RepairPorts {
  repo: import("./ports.js").RepoPort;
  transport: import("./ports.js").TransportPort;
}
