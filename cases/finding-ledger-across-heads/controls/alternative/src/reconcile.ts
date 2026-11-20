import { concernKey } from "./ledger.js";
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
 * Reconcile the ledger against a new head.
 *
 * This is an independent correct implementation used to confirm grader
 * independence. Where the reference applies the comparison's per-file line
 * alignment directly, this version locates each anchor by its recorded
 * content inside the new snapshot: an anchor whose text sits at exactly one
 * new line moves there, and an anchor whose text appears nowhere in the new
 * file is gone. Entries are folded into a key-indexed map rather than
 * rewritten in place.
 */
export function reconcile(ledger: Ledger | undefined, options: ReconcileOptions): ReconcileResult {
  const prior = ledger?.entries ?? [];
  const comparison = options.steps.compare();
  if (comparison.status === "unavailable") {
    const preserved: Ledger = { entries: prior.map((entry) => ({ ...entry })) };
    if (ledger?.head !== undefined) preserved.head = ledger.head;
    return { outcome: "deferred", ledger: preserved };
  }

  const { next } = comparison;
  const findings = options.steps.review(next);
  const reported = new Set(findings.map((finding) => concernKey(finding)));
  const owners = new Map(options.comments.list().map((comment) => [comment.id, comment.author]));
  const owns = (commentId: string | undefined): boolean =>
    commentId !== undefined && owners.get(commentId) === options.author;

  const locate = (path: string, text: string): number | null => {
    const lines = next.files[path];
    if (lines === undefined) return null;
    const index = lines.indexOf(text);
    return index === -1 ? null : index + 1;
  };

  const next_entries: LedgerEntry[] = [];
  for (const before of prior) {
    if (before.status !== "active") {
      next_entries.push({ ...before, concern: { ...before.concern } });
      continue;
    }
    const line = locate(before.concern.anchor.path, before.concern.anchor.text);
    if (line === null) {
      const outdated: LedgerEntry = { ...before, status: "outdated" };
      next_entries.push(outdated);
      if (owns(before.commentId)) options.comments.markOutdated(before.commentId!);
      continue;
    }
    const moved: LedgerEntry = {
      ...before,
      concern: { ...before.concern, anchor: { ...before.concern.anchor, line } },
    };
    if (!reported.has(moved.concern.key)) {
      next_entries.push({ ...moved, status: "resolved" });
      if (owns(before.commentId)) options.comments.resolve(before.commentId!);
    } else {
      next_entries.push(moved);
    }
  }

  const active = new Set(
    next_entries.filter((entry) => entry.status === "active").map((entry) => entry.concern.key),
  );
  const queued = new Set<string>();
  for (const finding of findings) {
    const key = concernKey(finding);
    if (active.has(key) || queued.has(key)) continue;
    queued.add(key);
    const concern: Concern = { key, claim: finding.claim, anchor: { ...finding.anchor } };
    next_entries.push({ concern, status: "active", commentId: options.comments.post(concern) });
  }

  const result: Ledger = { entries: next_entries, head: next };
  return { outcome: "applied", ledger: result };
}
