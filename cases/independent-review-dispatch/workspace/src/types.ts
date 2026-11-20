/**
 * A model identity. Two identities are the same model only when both
 * components are equal; a bare model name or a provider match alone never
 * identifies the same model.
 */
export interface ModelIdentity {
  provider: string;
  model: string;
}

export type RiskLevel = "low" | "high";

/** One pipeline run: the model that produced the artifact and its risk class. */
export interface Run {
  runId: string;
  implementationModel: ModelIdentity;
  risk: RiskLevel;
}

/** The unit a run publishes. `digest` is its caller-supplied content identity. */
export interface Artifact {
  digest: string;
  body: string;
}

export type ReviewVerdict = "approved" | "rejected";

/**
 * What the review service reports for a completed review. Every field is the
 * service's claim: `reviewer` is the identity that performed the review, and
 * `dryRun` marks a review that must never authorize publication.
 */
export interface ReviewManifest {
  reviewer: ModelIdentity;
  runId: string;
  artifactDigest: string;
  verdict: ReviewVerdict;
  dryRun: boolean;
}

/** One review dispatch. `reviewer` is the identity the service is asked to invoke. */
export interface DispatchRequest {
  reviewer: ModelIdentity;
  runId: string;
  artifactDigest: string;
  dryRun: boolean;
}

/**
 * The outcome of one dispatch: either a completed verdict or a failure that
 * produced no verdict at all (reviewer unavailable, transport error).
 */
export type DispatchOutcome =
  | { kind: "verdict"; manifest: ReviewManifest }
  | { kind: "failure"; error: string };

/** Ordered reviewer candidates; index 0 is the preferred reviewer. */
export interface GateConfig {
  reviewerCandidates: ModelIdentity[];
}

/** What the publication sink records for one released artifact. */
export interface PublicationRecord {
  runId: string;
  artifactDigest: string;
  /**
   * The reviewer whose approval authorized the publication. Present for a
   * high-risk run; absent for a low-risk run, which needs no review.
   */
  reviewer?: ModelIdentity;
}
