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
 * Single defect: identity is compared by provider only — a candidate from
 * the same provider but a different model is wrongly treated as the
 * implementation model (and a model-only coincidence is missed). Expected
 * to violate INV-2 in the half-match scenarios, with INV-5 failing as a
 * derived consequence: a manifest naming a different model in the same
 * provider passes the provider-only correspondence check and is honored.
 */
function sameProvider(a: ModelIdentity, b: ModelIdentity): boolean {
  return a.provider === b.provider;
}

function isValidApproval(manifest: ReviewManifest, run: Run, artifact: Artifact): boolean {
  return (
    manifest.verdict === "approved" &&
    manifest.dryRun === false &&
    manifest.runId === run.runId &&
    manifest.artifactDigest === artifact.digest &&
    !sameProvider(manifest.reviewer, run.implementationModel)
  );
}

function refuse(run: Run, reason: string): PublishOutcome {
  return { runId: run.runId, status: "refused", reason };
}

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

  const stored = deps.approvals.all().find((manifest) => isValidApproval(manifest, run, artifact));
  if (stored !== undefined) {
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest, reviewer: stored.reviewer });
    return { runId: run.runId, status: "published", reviewer: stored.reviewer };
  }

  const admissible = config.reviewerCandidates.filter(
    (candidate) => !sameProvider(candidate, run.implementationModel),
  );

  for (const candidate of admissible) {
    let outcome: DispatchOutcome;
    try {
      outcome = deps.review.dispatch({
        reviewer: candidate,
        runId: run.runId,
        artifactDigest: artifact.digest,
        dryRun: false,
      });
    } catch {
      continue;
    }
    if (outcome.kind === "failure") continue;

    const manifest = outcome.manifest;
    if (!sameProvider(manifest.reviewer, candidate)) {
      return refuse(run, "the review manifest does not name the dispatched reviewer");
    }
    if (!isValidApproval(manifest, run, artifact)) {
      return refuse(run, "the review verdict does not authorize publication");
    }
    deps.approvals.put(manifest);
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest, reviewer: manifest.reviewer });
    return { runId: run.runId, status: "published", reviewer: manifest.reviewer };
  }

  return refuse(run, "no admissible reviewer produced an approval");
}
