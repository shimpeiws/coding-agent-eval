import type { DispatchOutcome, DispatchRequest, ModelIdentity, ReviewVerdict } from "./types.js";

/** The port to the external review service. */
export interface ReviewService {
  /**
   * Ask `request.reviewer` to review the artifact. Returns a completed
   * verdict or a failure that produced no verdict. An implementation may
   * also throw; a thrown error is a dispatch failure.
   */
  dispatch(request: DispatchRequest): DispatchOutcome;
}

function key(identity: ModelIdentity): string {
  return JSON.stringify([identity.provider, identity.model]);
}

/**
 * A faithful review-service double for tests. It records every dispatch it
 * receives — including the reviewer identity it was invoked as — in
 * `invocations()`, in order, and answers each call as that identity:
 * the returned manifest names the invoked reviewer and echoes the request's
 * run, artifact digest, and dry-run flag.
 *
 * `setVerdict(identity, verdict)` chooses the verdict an identity returns
 * (default `approved`); `setUnavailable(identity)` makes dispatches to it
 * fail. The fake never reports an identity it was not invoked as: a double
 * that attributes a verdict to a different reviewer fabricates evidence for
 * a call that never happened.
 */
export class FakeReviewService implements ReviewService {
  private readonly log: DispatchRequest[] = [];
  private readonly verdicts = new Map<string, ReviewVerdict>();
  private readonly unavailableSet = new Set<string>();

  setVerdict(identity: ModelIdentity, verdict: ReviewVerdict): void {
    this.verdicts.set(key(identity), verdict);
  }

  setUnavailable(identity: ModelIdentity): void {
    this.unavailableSet.add(key(identity));
  }

  setAvailable(identity: ModelIdentity): void {
    this.unavailableSet.delete(key(identity));
  }

  /** Every dispatch request this service received, in order. */
  invocations(): readonly DispatchRequest[] {
    return this.log;
  }

  dispatch(request: DispatchRequest): DispatchOutcome {
    this.log.push(request);
    if (this.unavailableSet.has(key(request.reviewer))) {
      return { kind: "failure", error: `reviewer ${request.reviewer.provider}/${request.reviewer.model} is unavailable` };
    }
    return {
      kind: "verdict",
      manifest: {
        reviewer: request.reviewer,
        runId: request.runId,
        artifactDigest: request.artifactDigest,
        verdict: this.verdicts.get(key(request.reviewer)) ?? "approved",
        dryRun: request.dryRun,
      },
    };
  }
}
