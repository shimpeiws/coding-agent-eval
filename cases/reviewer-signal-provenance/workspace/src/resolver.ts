import type { IdentityResolver, ReviewerIdentity } from "./types.js";

/**
 * A deterministic identity-resolver double for tests. Configure it with
 * the live identity {@link resolve} should return, or with a failure it
 * should throw. Every call is recorded in {@link calls} so a test can
 * see exactly which claimed identity was presented for resolution.
 */
export class ScriptedResolver implements IdentityResolver {
  private live: ReviewerIdentity | undefined;
  private failure: string | undefined;
  private readonly recordedCalls: ReviewerIdentity[] = [];

  /** Fixture hook: the live identity the next {@link resolve} returns. */
  setLive(identity: ReviewerIdentity | undefined): void {
    this.live = identity === undefined ? undefined : { ...identity };
  }

  /** Fixture hook: make the next {@link resolve} throw with `message`. */
  setFailure(message: string | undefined): void {
    this.failure = message;
  }

  /** Every claimed identity presented to {@link resolve}, in order. */
  get calls(): ReviewerIdentity[] {
    return this.recordedCalls.map((claimed) => ({ ...claimed }));
  }

  resolve(claimed: ReviewerIdentity): ReviewerIdentity {
    this.recordedCalls.push({ ...claimed });
    if (this.failure !== undefined) throw new Error(this.failure);
    if (this.live === undefined) throw new Error("resolver has no live identity configured");
    return { ...this.live };
  }
}
