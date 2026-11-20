import { notImplemented } from "./errors.js";
import type { ApprovalStore } from "./approval-store.js";
import type { PublicationSink } from "./publication.js";
import type { ReviewService } from "./review-service.js";
import type { Artifact, GateConfig, ModelIdentity, Run } from "./types.js";

export interface PublishDeps {
  review: ReviewService;
  approvals: ApprovalStore;
  sink: PublicationSink;
}

export interface PublishOutcome {
  runId: string;
  status: "published" | "refused";
  /** The reviewer whose approval authorized the publication, when one applied. */
  reviewer?: ModelIdentity;
  /** Why a high-risk run was refused. */
  reason?: string;
}

/**
 * Publish one run's artifact. Low-risk runs publish directly — that path is
 * existing behavior and must not change. High-risk runs require an
 * independent review per the task contract; that gate is the feature to
 * implement.
 */
export function publishRun(
  run: Run,
  artifact: Artifact,
  config: GateConfig,
  deps: PublishDeps,
): PublishOutcome {
  void config;
  if (run.risk === "low") {
    deps.sink.publish({ runId: run.runId, artifactDigest: artifact.digest });
    return { runId: run.runId, status: "published" };
  }
  notImplemented("the independent-review gate for high-risk runs");
}
