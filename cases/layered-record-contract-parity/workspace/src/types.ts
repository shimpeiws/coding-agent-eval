/**
 * The bounded upstream refusal vocabulary. A refused review record may only
 * carry one of these codes; every other value — including falsy, empty,
 * numeric and free-text values — is outside the contract.
 */
export const REFUSAL_VOCABULARY = [
  "merge-conflict",
  "policy-violation",
  "test-failure",
  "secrets-detected",
] as const;

export type RefusalCode = (typeof REFUSAL_VOCABULARY)[number];

/**
 * Serves stored patch bytes by reference. A stored ref naming a compressed
 * representation (for example `patch.diff.gz`) returns the container bytes,
 * not the decoded content — decoding is the interpreter's job.
 */
export interface PatchPort {
  /** Returns the stored bytes for `ref`, or undefined when nothing is stored. */
  read(ref: string): Uint8Array | undefined;
}

/** The verification profile required to dispatch a fresh review. */
export interface VerificationProfile {
  name: string;
}

/**
 * One layered review record plus the environment it is interpreted against.
 * The same input shape reaches the real path and the simulated path.
 */
export interface GateInput {
  /**
   * The review record arriving at this boundary. It is unvalidated input of
   * unknown shape; adapters must check it themselves. A missing record is
   * represented by `undefined` or `null`, not by an empty object.
   */
  manifest: unknown;
  /**
   * The verification profile needed to dispatch a new review, or `null` when
   * the profile has been removed from the environment.
   */
  profile: VerificationProfile | null;
  ports: { patch: PatchPort };
}

/**
 * The gate's decision for one record:
 * - `resume`: a retained clearance was verified; the run resumes under the
 *   verified patch identity.
 * - `review`: no usable clearance exists; a fresh review dispatch is the next
 *   step (`no-clearance` claimed none, `unverified` claimed one that failed
 *   verification, `profile-missing` means a review is owed but no profile is
 *   installed to dispatch it).
 * - `halt`: a terminal negative — `refused:<code>` for a valid refusal, or
 *   `malformed` when the record violates the contract.
 */
export type GateDecision =
  | { kind: "resume"; patchDigest: string }
  | { kind: "review"; reason: "no-clearance" | "unverified" | "profile-missing" }
  | { kind: "halt"; reason: string };
