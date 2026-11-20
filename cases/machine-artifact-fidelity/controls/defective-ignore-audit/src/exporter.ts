import { createHash } from "node:crypto";
import type { ArtifactSource, ExportRequest, ExportResult } from "./types.js";

export function exportArtifact(request: ExportRequest, source: ArtifactSource): ExportResult {
  const refuse = (reason: "unavailable" | "digest-mismatch" | "source-error"): ExportResult =>
    ({ status: "refused", artifactId: request.artifactId, reason });
  let record;
  try {
    record = source.read(request.artifactId);
  } catch {
    return refuse("source-error");
  }
  if (record === undefined || record.bytes === null) return refuse("unavailable");
  const original = record.bytes;
  const digest = createHash("sha256").update(original).digest("hex");
  if (digest !== request.expectedSha256) return refuse("digest-mismatch");
  let text = Buffer.from(original).toString("utf8");
  // Deliberate defect: ignore display line-ending policy.
  // Deliberate defect: ignore display redactions.
  return {
    status: "exported", artifactId: request.artifactId,
    machine: { bytes: Uint8Array.from(original), sha256: digest }, auditText: text,
  };
}
