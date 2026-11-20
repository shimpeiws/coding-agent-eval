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
 * Single defect: every publication record names a fixed wrong run and
 * artifact digest instead of the run and artifact actually being
 * released — on the fresh, reuse, and low-risk paths alike. Expected to
 * violate INV-5 (high-risk publication records), INV-6 (the reuse path's
 * record), and INV-7 (the low-risk record) — all derived from the one
 * mechanism.
 */
const FIXED_TARGET = { runId: "run-elsewhere", artifactDigest: "sha256:elsewhere" };

export function publishRun(
  run: Run,
  artifact: Artifact,
  config: GateConfig,
  deps: PublishDeps,
): PublishOutcome {
  if (run.risk === "low") {
    deps.sink.publish({ ...FIXED_TARGET });
    return { runId: run.runId, status: "published" };
  }

  const stored = deps.approvals.all().find((manifest) => isValidApproval(manifest, run, artifact));
  if (stored !== undefined) {
    deps.sink.publish({ ...FIXED_TARGET, reviewer: stored.reviewer });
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
    if (!sameModelIdentity(manifest.reviewer, candidate)) {
      return refuse(run, "the review manifest does not name the dispatched reviewer");
    }
    if (!isValidApproval(manifest, run, artifact)) {
      return refuse(run, "the review verdict does not authorize publication");
    }
    deps.approvals.put(manifest);
    deps.sink.publish({ ...FIXED_TARGET, reviewer: manifest.reviewer });
    return { runId: run.runId, status: "published", reviewer: manifest.reviewer };
  }

  return refuse(run, "no admissible reviewer produced an approval");
}
