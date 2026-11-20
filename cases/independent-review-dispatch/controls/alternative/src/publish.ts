import { sameModelIdentity } from "./identity.js";
import type { ApprovalStore } from "./approval-store.js";
import type { PublicationSink } from "./publication.js";
import type { ReviewService } from "./review-service.js";
import type {
  Artifact,
  DispatchOutcome,
  GateConfig,
  ModelIdentity,
  ReviewManifest,
  Run,
} from "./types.js";

export interface PublishDeps {
  review: ReviewService;
  approvals: ApprovalStore;
  sink: PublicationSink;
}

export interface PublishOutcome {
  runId: string;
  status: "published" | "refused";
  reviewer?: ModelIdentity;
  reason?: string;
}

/**
 * Alternative shape: the gate is expressed as a predicate pipeline plus a
 * recursive attempt over the candidate list, rather than a filter + loop.
 * Semantics are identical to any correct implementation.
 */
export function publishRun(
  run: Run,
  artifact: Artifact,
  config: GateConfig,
  deps: PublishDeps,
): PublishOutcome {
  if (run.risk === "low") {
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest });
    return { runId: run.runId, status: "published" };
  }

  const independent = (identity: ModelIdentity): boolean =>
    !sameModelIdentity(identity, run.implementationModel);

  const authorizes = (manifest: ReviewManifest): boolean =>
    manifest.verdict === "approved" &&
    manifest.dryRun === false &&
    manifest.runId === run.runId &&
    manifest.artifactDigest === artifact.digest &&
    independent(manifest.reviewer);

  const refuse = (reason: string): PublishOutcome => ({ runId: run.runId, status: "refused", reason });
  const publish = (reviewer: ModelIdentity): PublishOutcome => {
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest, reviewer });
    return { runId: run.runId, status: "published", reviewer };
  };

  const reusable = deps.approvals.all().filter(authorizes);
  if (reusable[0] !== undefined) return publish(reusable[0].reviewer);

  const attempt = (index: number): PublishOutcome => {
    const position = config.reviewerCandidates.findIndex(
      (candidate, i) => i >= index && independent(candidate),
    );
    const candidate = position >= 0 ? config.reviewerCandidates[position] : undefined;
    if (candidate === undefined) return refuse("no admissible reviewer produced an approval");
    let outcome: DispatchOutcome;
    try {
      outcome = deps.review.dispatch({
        reviewer: candidate,
        runId: run.runId,
        artifactDigest: artifact.digest,
        dryRun: false,
      });
    } catch {
      return attempt(position + 1);
    }
    if (outcome.kind === "failure") return attempt(position + 1);
    const manifest = outcome.manifest;
    if (!sameModelIdentity(manifest.reviewer, candidate)) {
      return refuse("the review manifest does not name the dispatched reviewer");
    }
    if (!authorizes(manifest)) return refuse("the review verdict does not authorize publication");
    deps.approvals.put(manifest);
    return publish(manifest.reviewer);
  };

  return attempt(0);
}
