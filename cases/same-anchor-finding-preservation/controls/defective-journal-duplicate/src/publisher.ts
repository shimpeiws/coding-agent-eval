import { createHash } from "node:crypto";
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

function section(finding: Finding): string {
  return `${findingMarker(finding.findingId)}\n${normalizeText(finding.claim)}\n${normalizeText(finding.evidence)}`;
}

function digest(text: string): string {
  return createHash("sha256").update(normalizeText(text)).digest("hex").slice(0, 16);
}

function shows(comment: PostedComment, finding: Finding): boolean {
  const text = normalizeText(comment.text);
  return (
    text.includes(findingMarker(finding.findingId)) &&
    text.includes(normalizeText(finding.claim)) &&
    text.includes(normalizeText(finding.evidence))
  );
}

export function createPublisher(deps: PublisherDeps): Publisher {
  const journal = deps.journal;

  function decide(verdictId: string, write: boolean): PublishResult {
    const verdict: Verdict | undefined = deps.verdicts.get(verdictId);
    if (verdict === undefined) throw new Error(`no verdict ${verdictId}`);

    const byAnchor = new Map<string, Finding[]>();
    for (const finding of verdict.findings) {
      const key = anchorKey(finding.anchor);
      const group = byAnchor.get(key) ?? [];
      group.push(finding);
      byAnchor.set(key, group);
    }

    const decisions = new Map<string, FindingDecision>();
    const existing = deps.comments.all();

    for (const [key, group] of byAnchor) {
      // Per-finding carrier resolution: a valid split layout (separate
      // comments each carrying one finding) is preserved, and each
      // carrier keeps exactly the findings whose markers it embeds.
      const carriers = new Map<PostedComment, Finding[]>();
      const uncarried: Finding[] = [];
      for (const finding of group) {
        const carrier = existing.find(
          (comment) =>
            comment.author === "self" &&
            comment.anchorKey === key &&
            comment.text.includes(findingMarker(finding.findingId)),
        );
        if (carrier === undefined) {
          uncarried.push(finding);
        } else {
          const bucket = carriers.get(carrier) ?? [];
          bucket.push(finding);
          carriers.set(carrier, bucket);
        }
      }

      // Uncarried findings publish together into one new own comment.
      let fresh: PostedComment | undefined;
      if (uncarried.length > 0 && write) {
        fresh = deps.comments.post({
          anchorKey: key,
          marker: uncarried.map((f) => findingMarker(f.findingId)).join(" "),
          text: uncarried.map(section).join("\n\n"),
        });
      }
      for (const finding of uncarried) {
        decisions.set(finding.findingId, {
          findingId: finding.findingId,
          anchorKey: key,
          outcome: "published",
          targetId: fresh?.commentId ?? null,
          digest: digest(section(finding)),
        });
      }

      for (const [carrier, carried] of carriers) {
        const desired = carried.map(section).join("\n\n");
        const stale = normalizeText(carrier.text) !== normalizeText(desired);
        if (stale && write) deps.comments.edit(carrier.commentId, desired);
        for (const finding of carried) {
          decisions.set(finding.findingId, {
            findingId: finding.findingId,
            anchorKey: key,
            outcome: shows(carrier, finding) ? "unchanged" : "updated",
            targetId: carrier.commentId,
            digest: digest(section(finding)),
          });
        }
      }
    }

    const result: PublishResult = {
      verdictId,
      decisions: verdict.findings.map((finding) => decisions.get(finding.findingId)!),
    };

    if (write) {
      for (const decision of result.decisions.map(() => result.decisions[0]!)) {
        journal.append({
          kind: "post-decision",
          findingId: decision.findingId,
          outcome: decision.outcome,
          targetId: decision.targetId,
          digest: decision.digest,
        });
      }
    }
    return result;
  }

  return {
    publish: (verdictId) => decide(verdictId, true),
    planPublish: (verdictId) => decide(verdictId, false),
    close() {},
  };
}
