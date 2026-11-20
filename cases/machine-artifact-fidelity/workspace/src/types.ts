export interface ArtifactRecord {
  /** null means original bytes are unavailable; auditFallback is never original. */
  bytes: Uint8Array | null;
  auditFallback?: string;
}
export interface ArtifactSource {
  /** undefined means unknown id. The source may throw or return a shared view. */
  read(artifactId: string): ArtifactRecord | undefined;
}
export interface ExportRequest {
  artifactId: string;
  /** Trusted identity supplied by the caller, not a hash of the audit view. */
  expectedSha256: string;
  audit: { lineEndings: "preserve" | "lf"; redact: readonly string[] };
}
export type ExportResult =
  | { status: "exported"; artifactId: string;
      machine: { bytes: Uint8Array; sha256: string }; auditText: string }
  | { status: "refused"; artifactId: string;
      reason: "unavailable" | "digest-mismatch" | "source-error" };
