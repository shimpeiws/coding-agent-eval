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

function cloneEntry(prior: LedgerEntry): LedgerEntry {
  const entry: LedgerEntry = {
    concern: { ...prior.concern, anchor: { ...prior.concern.anchor } },
    status: prior.status,
  };
  if (prior.commentId !== undefined) entry.commentId = prior.commentId;
  return entry;
}

/**
 * Single-defect control: foreign-marker ownership. A concern's comments are
 * located by scanning comment bodies for the concern's marker rather than by
 * the recorded comment id and the authenticated author, so a comment written
 * by anyone who quoted the marker is resolved or marked outdated as if the
 * ledger owned it.
 */
export function reconcile(ledger: Ledger | undefined, options: ReconcileOptions): ReconcileResult {
  const entries = (ledger?.entries ?? []).map(cloneEntry);
  const result: Ledger = { entries };
  if (ledger?.head !== undefined) result.head = ledger.head;

  const comparison = options.steps.compare();
  if (comparison.status === "unavailable") {
    return { outcome: "deferred", ledger: result };
  }

  const findings = options.steps.review(comparison.next);
  const comments = options.comments.list();
  const marked = (key: string): string[] =>
    comments.filter((comment) => comment.body.includes(concernMarker(key))).map((comment) => comment.id);

  const reported = new Set(findings.map((finding) => concernKey(finding)));

  for (let i = 0; i < entries.length; i += 1) {
    const prior = entries[i]!;
    if (prior.status !== "active") continue;
    const moved = comparison.files.get(prior.concern.anchor.path)?.moved.get(prior.concern.anchor.line);
    if (moved === undefined || moved === null) {
      entries[i] = { ...prior, status: "outdated" };
      for (const id of marked(prior.concern.key)) options.comments.markOutdated(id);
      continue;
    }
    const reanchored: LedgerEntry = {
      ...prior,
      concern: { ...prior.concern, anchor: { ...prior.concern.anchor, line: moved } },
    };
    entries[i] = reanchored;
    if (!reported.has(reanchored.concern.key)) {
      entries[i] = { ...reanchored, status: "resolved" };
      for (const id of marked(prior.concern.key)) options.comments.resolve(id);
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

  result.head = comparison.next;
  return { outcome: "applied", ledger: result };
}
