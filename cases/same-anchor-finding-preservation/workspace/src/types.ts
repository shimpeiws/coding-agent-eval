/** A review anchor — the coarse location key legacy tooling dedupes on. */
export interface Anchor {
  path: string;
  line: number;
  category: string;
}

/** One affirmed review finding carried by a completed verdict. */
export interface Finding {
  /** Stable identity; survives rewording of claim/evidence. */
  findingId: string;
  claim: string;
  evidence: string;
  anchor: Anchor;
}

/** A completed review verdict — the publishable unit. */
export interface Verdict {
  verdictId: string;
  findings: Finding[];
}

export type CommentAuthor = "self" | "foreign";

/**
 * A posted inline review comment. `revision` increments on every edit,
 * so no-op republication leaves the durable record untouched.
 */
export interface PostedComment {
  commentId: string;
  anchorKey: string;
  author: CommentAuthor;
  /** Ownership/identity marker text embedded in `text`, or null. */
  marker: string | null;
  text: string;
  revision: number;
}

export type PostOutcome = "published" | "updated" | "unchanged";

/** The decision a publish/plan call returns for one affirmed finding. */
export interface FindingDecision {
  findingId: string;
  anchorKey: string;
  outcome: PostOutcome;
  /** Comment that carries (or would carry) the finding; null if none. */
  targetId: string | null;
  /** Opaque non-empty digest of the displayed content the decision used. */
  digest: string;
}

export interface PublishResult {
  verdictId: string;
  decisions: FindingDecision[];
}

/** The typed, operator-enumerable record every publish decision leaves. */
export interface PostDecisionAudit {
  kind: "post-decision";
  findingId: string;
  outcome: PostOutcome;
  targetId: string | null;
  digest: string;
}
