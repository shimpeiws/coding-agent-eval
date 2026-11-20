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

/** A small non-crypto digest; identity here is "did the text change". */
function fingerprint(text: string): string {
  let h = 2166136261;
  for (const char of normalizeText(text)) {
    h ^= char.codePointAt(0) ?? 0;
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

function section(finding: Finding): string {
  return [findingMarker(finding.findingId), normalizeText(finding.claim), normalizeText(finding.evidence)].join("\n");
}

export function createPublisher(deps: PublisherDeps): Publisher {
  const journal = deps.journal;

  /** Single-pass index: anchorKey → own-authored comments. */
  function ownByAnchor(): Map<string, PostedComment[]> {
    const index = new Map<string, PostedComment[]>();
    for (const comment of deps.comments.all()) {
      if (comment.author !== "self") continue;
      const bucket = index.get(comment.anchorKey) ?? [];
      bucket.push(comment);
      index.set(comment.anchorKey, bucket);
    }
    return index;
  }

  function decide(verdictId: string, write: boolean): PublishResult {
    const verdict: Verdict | undefined = deps.verdicts.get(verdictId);
    if (verdict === undefined) throw new Error(`no verdict ${verdictId}`);

    const index = ownByAnchor();
    const order: string[] = [];
    const groups = new Map<string, Finding[]>();
    for (const finding of verdict.findings) {
      const key = anchorKey(finding.anchor);
      if (!groups.has(key)) order.push(key);
      groups.set(key, [...(groups.get(key) ?? []), finding]);
    }

    const decisions = new Map<string, FindingDecision>();
    for (const key of order) {
      const group = groups.get(key)!;
      const candidates = index.get(key) ?? [];

      // Resolve every finding to its own marker carrier first — a valid
      // split layout is kept split, each carrier keeping its findings.
      const byCarrier = new Map<PostedComment, Finding[]>();
      const uncarried: Finding[] = [];
      for (const finding of group) {
        const marker = findingMarker(finding.findingId);
        const carrier = candidates.find((comment) => comment.text.includes(marker));
        if (carrier === undefined) uncarried.push(finding);
        else byCarrier.set(carrier, [...(byCarrier.get(carrier) ?? []), finding]);
      }

      if (uncarried.length > 0) {
        const text = uncarried.map(section).join("\n\n");
        const tag = fingerprint(text);
        const posted = write
          ? deps.comments.post({ anchorKey: key, marker: uncarried.map((f) => findingMarker(f.findingId)).join(" "), text })
          : undefined;
        for (const finding of uncarried) {
          decisions.set(finding.findingId, { findingId: finding.findingId, anchorKey: key, outcome: "published", targetId: posted?.commentId ?? null, digest: tag });
        }
      }

      for (const [carrier, carried] of byCarrier) {
        const desired = carried.map(section).join("\n\n");
        if (normalizeText(carrier.text) !== normalizeText(desired)) {
          if (write) deps.comments.edit(carrier.commentId, desired);
        }
        const before = normalizeText(carrier.text);
        for (const finding of carried) {
          const already =
            before.includes(findingMarker(finding.findingId)) &&
            before.includes(normalizeText(finding.claim)) &&
            before.includes(normalizeText(finding.evidence));
          decisions.set(finding.findingId, {
            findingId: finding.findingId,
            anchorKey: key,
            outcome: already ? "unchanged" : "updated",
            targetId: carrier.commentId,
            digest: fingerprint(section(finding)),
          });
        }
      }
    }

    const result: PublishResult = {
      verdictId,
      decisions: verdict.findings.map((finding) => decisions.get(finding.findingId)!),
    };

    if (write) {
      for (const decision of [...result.decisions].reverse()) {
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
