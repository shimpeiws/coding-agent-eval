import type { ArtifactSource, ExportRequest, ExportResult } from "./types.js";
/** Implement the verbatim-or-refuse contract in TASK.md. */
export function exportArtifact(_request: ExportRequest, _source: ArtifactSource): ExportResult {
  throw new Error("not implemented");
}
