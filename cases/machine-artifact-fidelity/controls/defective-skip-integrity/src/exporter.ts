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
  // Deliberate defect: silently accept a source whose original identity does not match.
  let text = Buffer.from(original).toString("utf8");
  if (request.audit.lineEndings === "lf") text = text.replace(/\r\n?/g, "\n");
  for (const token of request.audit.redact) text = text.split(token).join("[REDACTED]");
  return {
    status: "exported", artifactId: request.artifactId,
    machine: { bytes: Uint8Array.from(original), sha256: digest }, auditText: text,
  };
}
