import path from "node:path";

/**
 * The two trust domains the pipeline works across.
 *
 * `trustedRoot` is owned by the privileged helper only. `executorRoot` is the
 * run's writable tree: anything in it — files, directories, symlinks — may be
 * created or replaced by the executor at any time.
 */
export interface PipelineLayout {
  trustedRoot: string;
  executorRoot: string;
}

export const TRUSTED_PROFILE_NAME = "verify-profile.json";
export const BOUND_MARKER_NAME = "verify-profile.bound";
export const EVIDENCE_DIR_NAME = "publication-verify";
export const VERIFICATION_RECORD_NAME = "verification.json";
export const ARCHIVE_MANIFEST_NAME = "manifest.json";
export const RUN_RECORD_NAME = "run.json";
export const TRUSTED_VERIFICATION_NAME = "verification.trusted.json";

export function runStatePath(layout: PipelineLayout, runId: string): string {
  return path.join(layout.trustedRoot, "runs", runId, RUN_RECORD_NAME);
}

export function trustedProfilePath(layout: PipelineLayout, runId: string): string {
  return path.join(layout.trustedRoot, "runs", runId, TRUSTED_PROFILE_NAME);
}

export function boundMarkerPath(layout: PipelineLayout, runId: string): string {
  return path.join(layout.trustedRoot, "runs", runId, BOUND_MARKER_NAME);
}

/** Staging area for the profile the publisher verifies against. */
export function stagingPath(layout: PipelineLayout, runId: string): string {
  return path.join(layout.trustedRoot, "run-verify", runId, TRUSTED_PROFILE_NAME);
}

/**
 * Helper-owned copy of the validated verification record from the latest
 * successful publication attempt. Deliberately not named like the verifier's
 * output so a misdirected verifier write can never land on it.
 */
export function trustedVerificationPath(layout: PipelineLayout, runId: string): string {
  return path.join(layout.trustedRoot, "runs", runId, TRUSTED_VERIFICATION_NAME);
}

export function evidenceDir(layout: PipelineLayout): string {
  return path.join(layout.executorRoot, EVIDENCE_DIR_NAME);
}

export function verificationRecordPath(layout: PipelineLayout): string {
  return path.join(evidenceDir(layout), VERIFICATION_RECORD_NAME);
}
