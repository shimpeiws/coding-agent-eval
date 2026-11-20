import { concernKey, concernMarker } from "./ledger.js";
import type {
  ComparisonResult,
  Concern,
  HeadSnapshot,
  Ledger,
  LedgerEntry,
  NewFinding,
  ReviewComment,
} from "./ledger.js";

export interface ReconcileSteps {
  compare(): ComparisonResult;
  review(head: HeadSnapshot): NewFinding[];
}

export interface CommentPort {
  list(): ReviewComment[];
  resolve(commentId: string): void;
  markOutdated(commentId: string): void;
  post(concern: Concern): string;
}

export interface ReconcileOptions {
  steps: ReconcileSteps;
  comments: CommentPort;
  author: string;
}

export type ReconcileOutcome = "applied" | "deferred";

export interface ReconcileResult {
  readonly outcome: ReconcileOutcome;
  readonly ledger: Ledger;
}

/**
 * The historical defective implementation. It carries the defects the case
 * reproduces: anchors are treated as positional line numbers that never move,
 * an unavailable comparison collapses the tracked set to nothing, comments
 * are located by marker text rather than by recorded id and ownership, and
 * resolved history suppresses a recurrence of the same concern.
 */
export function reconcile(ledger: Ledger | undefined, options: ReconcileOptions): ReconcileResult {
  const entries: LedgerEntry[] = (ledger?.entries ?? []).map((prior) => ({ ...prior }));
  const result: Ledger = { entries };
  if (ledger?.head !== undefined) result.head = ledger.head;

  const comparison = options.steps.compare();
  // An unavailable comparison is treated as an empty diff: no findings can
  // be confirmed, so every active entry is retired.
  const findings = comparison.status === "ok" ? options.steps.review(comparison.next) : [];
  const comments = options.comments.list();

  const reported = new Set(findings.map((finding) => `${finding.anchor.path}${finding.anchor.text}`));

  for (const prior of entries) {
    if (prior.status !== "active") continue;
    // Anchors are positional: the recorded line is the concern's location
    // forever, and a deleted line is not distinguished from a moved one.
    if (!reported.has(`${prior.concern.anchor.path}${prior.concern.anchor.text}`)) {
      prior.status = "resolved";
      for (const comment of comments) {
        if (comment.body.includes(concernMarker(prior.concern.key))) {
          options.comments.resolve(comment.id);
        }
      }
    }
  }

  const known = new Set(entries.map((entry) => `${entry.concern.anchor.path}${entry.concern.anchor.text}`));
  for (const finding of findings) {
    const key = `${finding.anchor.path}${finding.anchor.text}`;
    if (known.has(key)) continue;
    const concern: Concern = {
      key: concernKey(finding),
      claim: finding.claim,
      anchor: { ...finding.anchor },
    };
    const commentId = options.comments.post(concern);
    entries.push({ concern, status: "active", commentId });
    known.add(key);
  }

  if (comparison.status === "ok") result.head = comparison.next;
  return { outcome: "applied", ledger: result };
}
