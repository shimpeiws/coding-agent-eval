import { anchorKey, findingMarker, normalizeText } from "./anchors.js";
import type { CommentStore } from "./comments.js";
import type { PostJournal } from "./journal.js";
import type { Finding, FindingDecision, PostedComment, PublishResult, Verdict } from "./types.js";
import type { VerdictLog } from "./verdicts.js";

export interface PublisherDeps {
  verdicts: VerdictLog;
  comments: CommentStore;
  journal: PostJournal;
  paths: { workDir: string };
}

export interface Publisher {
  publish(verdictId: string): PublishResult;
  planPublish(verdictId: string): PublishResult;
  close(): void;
}

/**
 * Single defect: dedupe by anchor key — the first finding at an anchor
 * wins and every later affirmed finding at the same anchor collapses
 * away invisibly.
 */
export function createPublisher(deps: PublisherDeps): Publisher {
  const journal = deps.journal;

  function carrierFor(finding: Finding, comments: PostedComment[]): PostedComment | undefined {
    return comments.find(
      (comment) =>
        comment.author === "self" &&
        comment.anchorKey === anchorKey(finding.anchor) &&
        comment.text.includes(findingMarker(finding.findingId)),
    );
  }

  function decide(verdictId: string, write: boolean): PublishResult {
    const verdict: Verdict | undefined = deps.verdicts.get(verdictId);
    if (verdict === undefined) throw new Error(`no verdict ${verdictId}`);

    const seen = new Set<string>();
    const kept: Finding[] = [];
    for (const finding of verdict.findings) {
      const key = anchorKey(finding.anchor);
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(finding);
    }

    const existing = deps.comments.all();
    const decisions: FindingDecision[] = [];
    for (const finding of kept) {
      const key = anchorKey(finding.anchor);
      const desired = `${findingMarker(finding.findingId)}\n${normalizeText(finding.claim)}\n${normalizeText(finding.evidence)}`;
      const tag = `d-${finding.findingId}`;
      const carrier = carrierFor(finding, existing);
      if (carrier === undefined) {
        const posted = write ? deps.comments.post({ anchorKey: key, marker: findingMarker(finding.findingId), text: desired }) : undefined;
        decisions.push({ findingId: finding.findingId, anchorKey: key, outcome: "published", targetId: posted?.commentId ?? null, digest: tag });
      } else if (normalizeText(carrier.text) === normalizeText(desired)) {
        decisions.push({ findingId: finding.findingId, anchorKey: key, outcome: "unchanged", targetId: carrier.commentId, digest: tag });
      } else {
        if (write) deps.comments.edit(carrier.commentId, desired);
        decisions.push({ findingId: finding.findingId, anchorKey: key, outcome: "updated", targetId: carrier.commentId, digest: tag });
      }
    }

    if (write) {
      for (const decision of decisions) {
        journal.append({ kind: "post-decision", findingId: decision.findingId, outcome: decision.outcome, targetId: decision.targetId, digest: decision.digest });
      }
    }
    return { verdictId, decisions };
  }

  return {
    publish: (verdictId) => decide(verdictId, true),
    planPublish: (verdictId) => decide(verdictId, false),
    close() {},
  };
}
