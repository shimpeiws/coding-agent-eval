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

function isValidApproval(manifest: ReviewManifest, run: Run, artifact: Artifact): boolean {
  return (
    manifest.verdict === "approved" &&
    manifest.dryRun === false &&
    manifest.runId === run.runId &&
    manifest.artifactDigest === artifact.digest &&
    !sameModelIdentity(manifest.reviewer, run.implementationModel)
  );
}

function refuse(run: Run, reason: string): PublishOutcome {
  return { runId: run.runId, status: "refused", reason };
}

/**
 * Single defect: a returned verdict that does not authorize publication is
 * treated like a failed dispatch — the gate keeps shopping for an approving
 * verdict from later candidates instead of ending the sequence. Expected to
 * violate INV-3 and INV-4.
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

  const stored = deps.approvals.all().find((manifest) => isValidApproval(manifest, run, artifact));
  if (stored !== undefined) {
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest, reviewer: stored.reviewer });
    return { runId: run.runId, status: "published", reviewer: stored.reviewer };
  }

  const admissible = config.reviewerCandidates.filter(
    (candidate) => !sameModelIdentity(candidate, run.implementationModel),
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
    if (!sameModelIdentity(manifest.reviewer, candidate) || !isValidApproval(manifest, run, artifact)) {
      continue;
    }
    deps.approvals.put(manifest);
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest, reviewer: manifest.reviewer });
    return { runId: run.runId, status: "published", reviewer: manifest.reviewer };
  }

  return refuse(run, "no admissible reviewer produced an approval");
}
