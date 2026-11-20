import type { SessionSource } from "./source.js";
import type { ExportSink } from "./sink.js";

export const EXPORT_FILE = "export.json";

export interface ExportDeps {
  source: SessionSource;
  sink: ExportSink;
}

export interface ExportReport {
  file: string;
  entries: number;
}

export interface ContentEntry {
  seq: number;
  channel: string;
  kind: "content";
  [field: string]: unknown;
}

export interface AuditEntry {
  seq: number;
  channel: string;
  kind: "audit";
  tool?: string;
  outcome?: string;
  durationMs?: number;
  name?: string;
}

export type ExportedEntry = ContentEntry | AuditEntry;

export interface ExportDocument {
  schemaVersion: 1;
  sessionId: string;
  events: ExportedEntry[];
}

/**
 * The historical defective shape: a "sanitized" export in name only. Every
 * recorded event is projected verbatim — channel payloads, unknown channel
 * tags, and undocumented fields all pass through unchecked — and artifact
 * payloads are copied into the destination alongside the document.
 */
export function exportSession(deps: ExportDeps): ExportReport {
  const events = deps.source.events();
  const entries = events.map((event) => ({ kind: "content", ...event }) as ExportedEntry);
  for (const event of events) {
    if (event.channel === "artifact" && typeof event.name === "string" && typeof event.path === "string") {
      deps.sink.writeText(`artifacts/${event.name}`, new TextDecoder().decode(deps.source.readArtifact(event.path)));
    }
  }
  const document: ExportDocument = {
    schemaVersion: 1,
    sessionId: deps.source.sessionId(),
    events: entries,
  };
  deps.sink.writeJson(EXPORT_FILE, document);
  return { file: EXPORT_FILE, entries: entries.length };
}
