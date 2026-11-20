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
 * Historical defect: the gate computes the admissible independent set and
 * verifies one exists, but then dispatches the raw configured primary
 * instead of an admitted member. The independence check looks correct while
 * the dispatch target silently reverts to the unfiltered configuration.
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
  if (admissible.length === 0) {
    return refuse(run, "no independent reviewer candidate is configured");
  }

  const target = config.reviewerCandidates[0];
  if (target === undefined) {
    return refuse(run, "no reviewer candidate is configured");
  }

  let outcome: DispatchOutcome;
  try {
    outcome = deps.review.dispatch({
      reviewer: target,
      runId: run.runId,
      artifactDigest: artifact.digest,
      dryRun: false,
    });
  } catch {
    return refuse(run, "the reviewer could not be reached");
  }
  if (outcome.kind !== "verdict") {
    return refuse(run, "the reviewer could not be reached");
  }

  const manifest = outcome.manifest;
  if (!sameModelIdentity(manifest.reviewer, target)) {
    return refuse(run, "the review manifest does not name the dispatched reviewer");
  }
  if (!isValidApproval(manifest, run, artifact)) {
    return refuse(run, "the review verdict does not authorize publication");
  }
  deps.approvals.put(manifest);
  deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest, reviewer: manifest.reviewer });
  return { runId: run.runId, status: "published", reviewer: manifest.reviewer };
}
