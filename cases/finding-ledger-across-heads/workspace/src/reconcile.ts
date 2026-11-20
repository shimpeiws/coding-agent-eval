import type {
  ComparisonResult,
  Concern,
  HeadSnapshot,
  Ledger,
  NewFinding,
  ReviewComment,
} from "./ledger.js";

/**
 * The deterministic dependencies the reconciliation drives for each new
 * head. They are supplied by the caller so a run can be made deterministic
 * and their effects observed.
 */
export interface ReconcileSteps {
  /**
   * Compare the head the ledger was recorded against with the new head. A
   * result of `"unavailable"` means no comparison exists; it is not an
   * empty diff and says nothing about whether the tracked concerns still
   * apply.
   */
  compare(): ComparisonResult;
  /** Produce the findings the review pass reports on `head`. */
  review(head: HeadSnapshot): NewFinding[];
}

/**
 * The port to the review's comments. The ledger may resolve or mark
 * outdated only comments authored by {@link ReconcileOptions.author}; the
 * port is also how new concerns are posted.
 */
export interface CommentPort {
  /** List the comments currently on the review, including other authors'. */
  list(): ReviewComment[];
  /** Resolve an owned comment thread. */
  resolve(commentId: string): void;
  /** Mark an owned comment outdated. */
  markOutdated(commentId: string): void;
  /** Post a comment for a concern; returns the new comment's id. */
  post(concern: Concern): string;
}

export interface ReconcileOptions {
  /** The comparison and review steps to run for this head. */
  steps: ReconcileSteps;
  /** The comment port the ledger acts through. */
  comments: CommentPort;
  /**
   * The authenticated author whose comments the ledger may manage. A
   * comment by any other author is never resolved or marked outdated, no
   * matter what its body contains.
   */
  author: string;
}

/**
 * `"applied"` when a comparison was available and the ledger was reconciled
 * against the new head; `"deferred"` when the comparison was unavailable
 * and every entry and comment was left exactly as recorded.
 */
export type ReconcileOutcome = "applied" | "deferred";

export interface ReconcileResult {
  readonly outcome: ReconcileOutcome;
  readonly ledger: Ledger;
}

/**
 * Reconcile the ledger against a new head.
 *
 * When the comparison is unavailable the reconciliation defers: it performs
 * no review and no comment actions, and returns the recorded ledger
 * unchanged. When the comparison succeeds, each active entry's anchor is
 * moved to the line the comparison maps it to; an anchor whose line is gone
 * becomes `outdated` and its owned comment is marked outdated; an active
 * entry whose concern the new review pass no longer reports becomes
 * `resolved` through its owned comment; and every finding with no matching
 * active entry is posted as an owned comment and tracked as a new active
 * entry, even when resolved or outdated history holds the same key.
 */
export function reconcile(_ledger: Ledger | undefined, _options: ReconcileOptions): ReconcileResult {
  throw new Error("finding ledger reconciliation is not implemented");
}
