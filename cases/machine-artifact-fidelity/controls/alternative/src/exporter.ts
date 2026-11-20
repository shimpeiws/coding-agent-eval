import { createHash } from "node:crypto";
import type { ArtifactSource, ExportRequest, ExportResult } from "./types.js";

export function exportArtifact(request: ExportRequest, source: ArtifactSource): ExportResult {
  let loaded;
  try { loaded = source.read(request.artifactId); }
  catch { return { status: "refused", artifactId: request.artifactId, reason: "source-error" }; }
  if (!loaded || loaded.bytes === null) {
    return { status: "refused", artifactId: request.artifactId, reason: "unavailable" };
  }
  // Materialize an owned snapshot before either consumer sees the artifact.
  const bytes = new Uint8Array(loaded.bytes.length);
  for (let n = 0; n < bytes.length; n += 1) bytes[n] = loaded.bytes[n]!;
  // Incremental hashing is independent of the display pipeline.
  const hash = createHash("sha256");
  for (let n = 0; n < bytes.length; n += 2) hash.update(bytes.subarray(n, n + 2));
  const sha256 = hash.digest("hex");
  if (request.expectedSha256 !== sha256) {
    return { status: "refused", artifactId: request.artifactId, reason: "digest-mismatch" };
  }
  const decoded = Buffer.from(bytes).toString("utf8");
  const chars: string[] = [];
  for (let n = 0; n < decoded.length; n += 1) {
    const ch = decoded[n]!;
    if (request.audit.lineEndings === "lf" && ch === "\r") {
      chars.push("\n");
      if (decoded[n + 1] === "\n") n += 1;
    } else chars.push(ch);
  }
  const auditText = request.audit.redact.reduce(
    (view, token) => view.replaceAll(token, "[REDACTED]"), chars.join(""));
  return { status: "exported", artifactId: request.artifactId,
    machine: { bytes, sha256 }, auditText };
}
