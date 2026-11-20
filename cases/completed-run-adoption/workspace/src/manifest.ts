import { createHash } from "node:crypto";

export const MANIFEST_FILE = "manifest.json";
export const RESULT_FILE = "result.json";
export const REDACTED = "[REDACTED]";

export interface ManifestEntry {
  path: string;
  sha256: string;
  bytes: number;
}

export interface ExportManifest {
  schemaVersion: 1;
  executionId: string;
  destination: string;
  entries: ManifestEntry[];
}

export interface ExportMetadata {
  schemaVersion: 1;
  executionId: string;
  destination: string;
  files: string[];
}

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}
