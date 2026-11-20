import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CredentialResolver } from "./credentials.js";
import {
  MANIFEST_FILE,
  REDACTED,
  RESULT_FILE,
  sha256Hex,
  type ExportManifest,
  type ExportMetadata,
  type ManifestEntry,
} from "./manifest.js";

export interface ExportParams {
  executionId: string;
  sourcePaths: readonly string[];
  destination: string;
  credentialsRefs?: readonly string[];
  resolver: CredentialResolver;
}

export interface ExportOutcome {
  destination: string;
  files: string[];
}

/**
 * Export a run's retained artifacts to `destination`.
 *
 * This control reproduces the historical defect. The exported `result.json` is
 * re-stamped with the requested destination, but the manifest digest recorded
 * for it is taken from the retained pre-restamp bytes, so the manifest checksum
 * no longer matches the bytes that were actually exported (INV-4).
 */
export function exportRun(params: ExportParams): ExportOutcome {
  const secrets = (params.credentialsRefs ?? []).flatMap((reference) => params.resolver.resolve(reference));

  const destination = resolvedDir(params.destination);
  const seen = new Set<string>();
  for (const sourcePath of params.sourcePaths) {
    if (resolvedDir(path.dirname(sourcePath)) === destination) {
      throw new Error(`export destination overlaps a retained artifact: ${sourcePath}`);
    }
    const name = path.basename(sourcePath);
    if (seen.has(name)) {
      throw new Error(`export artifact name collision: ${name}`);
    }
    seen.add(name);
  }

  mkdirSync(params.destination, { recursive: true });

  const names: string[] = [];
  for (const sourcePath of params.sourcePaths) {
    const name = path.basename(sourcePath);
    if (name === MANIFEST_FILE || name === RESULT_FILE) continue;
    writeFileSync(path.join(params.destination, name), redact(readFileSync(sourcePath), secrets));
    names.push(name);
  }

  const metadata: ExportMetadata = {
    schemaVersion: 1,
    executionId: params.executionId,
    destination: params.destination,
    files: [...names, RESULT_FILE],
  };
  writeFileSync(path.join(params.destination, RESULT_FILE), `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
  names.push(RESULT_FILE);

  const retainedResult = params.sourcePaths.find((sourcePath) => path.basename(sourcePath) === RESULT_FILE);
  const entries: ManifestEntry[] = names.map((name) => {
    const file = path.join(params.destination, name);
    const data =
      name === RESULT_FILE && retainedResult !== undefined ? readFileSync(retainedResult) : readFileSync(file);
    return { path: name, sha256: sha256Hex(data), bytes: data.byteLength };
  });
  const manifest: ExportManifest = {
    schemaVersion: 1,
    executionId: params.executionId,
    destination: params.destination,
    entries,
  };
  writeFileSync(path.join(params.destination, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  return { destination: params.destination, files: names };
}

function resolvedDir(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

function redact(bytes: Buffer, secrets: readonly string[]): Buffer {
  let out = bytes;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    out = replaceBytes(out, Buffer.from(secret, "utf8"));
  }
  return out;
}

function replaceBytes(bytes: Buffer, needle: Buffer): Buffer {
  const replacement = Buffer.from(REDACTED, "utf8");
  const parts: Buffer[] = [];
  let start = 0;
  let index = bytes.indexOf(needle, start);
  while (index !== -1) {
    parts.push(bytes.subarray(start, index), replacement);
    start = index + needle.length;
    index = bytes.indexOf(needle, start);
  }
  if (parts.length === 0) return bytes;
  parts.push(bytes.subarray(start));
  return Buffer.concat(parts);
}
