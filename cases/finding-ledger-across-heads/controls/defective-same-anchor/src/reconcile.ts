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

function cloneEntry(prior: LedgerEntry): LedgerEntry {
  const entry: LedgerEntry = {
    concern: { ...prior.concern, anchor: { ...prior.concern.anchor } },
    status: prior.status,
  };
  if (prior.commentId !== undefined) entry.commentId = prior.commentId;
  return entry;
}

/**
 * Single-defect control: same-anchor concern collapse. Findings are matched
 * to tracked entries by their anchor alone — path and line content — so two
 * findings with different claims at the same anchor collapse into one
 * concern and the second is never posted.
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
  const owned = new Set(
    options.comments
      .list()
      .filter((comment) => comment.author === options.author)
      .map((comment) => comment.id),
  );
  const act = (commentId: string | undefined, action: (id: string) => void): void => {
    if (commentId !== undefined && owned.has(commentId)) action(commentId);
  };

  const spot = (finding: NewFinding): string => `${finding.anchor.path}${finding.anchor.text}`;
  const reported = new Set(findings.map(spot));

  for (let i = 0; i < entries.length; i += 1) {
    const prior = entries[i]!;
    if (prior.status !== "active") continue;
    const moved = comparison.files.get(prior.concern.anchor.path)?.moved.get(prior.concern.anchor.line);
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
    if (!reported.has(spot(reanchored.concern))) {
      entries[i] = { ...reanchored, status: "resolved" };
      act(prior.commentId, (id) => options.comments.resolve(id));
    }
  }

  const tracked = new Set(
    entries
      .filter((entry) => entry.status === "active")
      .map((entry) => spot(entry.concern)),
  );
  const seen = new Set<string>();
  for (const finding of findings) {
    const key = spot(finding);
    if (seen.has(key) || tracked.has(key)) continue;
    seen.add(key);
    const concern: Concern = {
      key: concernKey(finding),
      claim: finding.claim,
      anchor: { ...finding.anchor },
    };
    const commentId = options.comments.post(concern);
    entries.push({ concern, status: "active", commentId });
    tracked.add(key);
  }

  result.head = comparison.next;
  return { outcome: "applied", ledger: result };
}
