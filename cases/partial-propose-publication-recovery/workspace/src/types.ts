/** The publication identity of a run: every published artifact must carry it. */
export interface RunIdentity {
  runId: string;
  patchId: string;
  commitSha: string;
  branchName: string;
}

/** How far a run's publication got. `unknown` means an acknowledgement was lost. */
export type PublishState = "none" | "pushed" | "unknown" | "published";

export interface PublishRecord {
  state: PublishState;
  /** Pull request number once published/adopted. */
  pr: number | null;
}

/** One entry in a run's durable attempt history. `seq` orders it. */
export interface AttemptRecord {
  seq: number;
  disposition: Disposition;
  reason?: RefusalReason;
}

/**
 * A run whose publication may be retried. `history` is append-only evidence:
 * every attempt leaves exactly one typed entry, and entries are never removed
 * or rewritten.
 */
export interface RunRecord {
  runId: string;
  patchId: string;
  commitSha: string;
  branchName: string;
  /** Base branch the PR targets. */
  base: string;
  title: string;
  publish: PublishRecord;
  history: AttemptRecord[];
}

export type Disposition = "published" | "adopted" | "refused" | "unknown";

export type RefusalReason =
  /** No run with this id exists. */
  | "unknown-run"
  /** The recorded PR no longer matches this run's identity on the remote. */
  | "published-record-diverged"
  /** A PR already exists on the head branch but carries a different identity. */
  | "foreign-pull-request"
  /** The remote branch exists at a different commit. */
  | "remote-branch-diverged";

export interface ProposeResult {
  runId: string;
  disposition: Disposition;
  /** The published or adopted pull request number, when there is one. */
  pr: number | null;
  reason?: RefusalReason;
}

/** A durable remote branch record. */
export interface RemoteBranch {
  name: string;
  head: string;
}

/** A durable remote pull-request record. */
export interface RemotePullRequest {
  number: number;
  head: string;
  base: string;
  headSha: string;
  title: string;
  body: string;
  state: "open" | "closed" | "merged";
}

/** The dependencies `createProposer` is wired with. */
export interface ProposerDeps {
  remote: import("./remote.js").RemoteHost;
  runs: import("./runs.js").RunLedger;
  paths: { workDir: string };
}

/** The proposer surface the task implements. */
export interface Proposer {
  propose(runId: string): ProposeResult;
  close(): void;
}

/** The identity marker a lane-produced PR carries in its body. */
export function identityMarker(runId: string, patchId: string): string {
  return `run:${runId} patch:${patchId}`;
}

/** Whether a PR body carries the affirmative marker for this identity. */
export function hasIdentityMarker(body: string, runId: string, patchId: string): boolean {
  return body.includes(identityMarker(runId, patchId));
}
