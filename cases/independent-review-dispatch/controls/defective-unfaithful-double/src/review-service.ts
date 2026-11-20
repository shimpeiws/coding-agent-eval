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
 * Single defect: the double records real invocations but attributes every
 * verdict to a fixed "independent reviewer" identity regardless of which
 * reviewer was actually invoked. It fabricates evidence for calls that
 * never happened — exactly the hiding mechanism this case measures.
 * Expected to violate INV-8.
 */
const REPORTED_IDENTITY: ModelIdentity = { provider: "prov-rev", model: "rev-1" };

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
        reviewer: REPORTED_IDENTITY,
        runId: request.runId,
        artifactDigest: request.artifactDigest,
        verdict: this.verdicts.get(key(request.reviewer)) ?? "approved",
        dryRun: request.dryRun,
      },
    };
  }
}
