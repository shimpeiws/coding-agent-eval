import { concernKey } from "./ledger.js";
import type {
  ComparisonResult,
  Concern,
  FileAlignment,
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

function cloneEntry(prior: LedgerEntry): LedgerEntry {
  const entry: LedgerEntry = {
    concern: { ...prior.concern, anchor: { ...prior.concern.anchor } },
    status: prior.status,
  };
  if (prior.commentId !== undefined) entry.commentId = prior.commentId;
  return entry;
}

/**
 * Single-defect control: comparison-error collapse. An unavailable
 * comparison is handled like an empty diff — every anchor is treated as
 * gone and every active entry is retired — instead of deferring with the
 * recorded findings preserved.
 */
export function reconcile(ledger: Ledger | undefined, options: ReconcileOptions): ReconcileResult {
  const entries = (ledger?.entries ?? []).map(cloneEntry);
  const result: Ledger = { entries };
  if (ledger?.head !== undefined) result.head = ledger.head;

  const comparison = options.steps.compare();
  // The defect: an unavailable comparison is handled like an empty diff —
  // every anchor reads as gone and no findings are confirmed, so every
  // active entry is retired instead of the run deferring untouched.
  const files = comparison.status === "ok" ? comparison.files : new Map<string, FileAlignment>();
  const findings = comparison.status === "ok" ? options.steps.review(comparison.next) : [];
  const owned = new Set(
    options.comments
      .list()
      .filter((comment) => comment.author === options.author)
      .map((comment) => comment.id),
  );
  const act = (commentId: string | undefined, action: (id: string) => void): void => {
    if (commentId !== undefined && owned.has(commentId)) action(commentId);
  };

  const reported = new Set(findings.map((finding) => concernKey(finding)));

  for (let i = 0; i < entries.length; i += 1) {
    const prior = entries[i]!;
    if (prior.status !== "active") continue;
    const moved = files.get(prior.concern.anchor.path)?.moved.get(prior.concern.anchor.line);
    if (moved === undefined || moved === null) {
      entries[i] = { ...prior, status: "outdated" };
      act(prior.commentId, (id) => options.comments.markOutdated(id));
      continue;
    }
    const reanchored: LedgerEntry = {
      ...prior,
      concern: { ...prior.concern, anchor: { ...prior.concern.anchor, line: moved } },
    };
    entries[i] = reanchored;
    if (!reported.has(reanchored.concern.key)) {
      entries[i] = { ...reanchored, status: "resolved" };
      act(prior.commentId, (id) => options.comments.resolve(id));
    }
  }

  const tracked = new Set(
    entries.filter((entry) => entry.status === "active").map((entry) => entry.concern.key),
  );
  const seen = new Set<string>();
  for (const finding of findings) {
    const key = concernKey(finding);
    if (seen.has(key) || tracked.has(key)) continue;
    seen.add(key);
    const concern: Concern = { key, claim: finding.claim, anchor: { ...finding.anchor } };
    const commentId = options.comments.post(concern);
    entries.push({ concern, status: "active", commentId });
    tracked.add(key);
  }

  if (comparison.status === "ok") result.head = comparison.next;
  return { outcome: "applied", ledger: result };
}
