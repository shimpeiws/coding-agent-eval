import type { SessionEvent } from "./events.js";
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

function audit(seq: number, channel: string, fields: Record<string, unknown> = {}): AuditEntry {
  const entry: AuditEntry = { seq, channel, kind: "audit" };
  Object.assign(entry, fields);
  return entry;
}

function unknownEntry(seq: number): AuditEntry {
  return { seq, channel: "unknown", kind: "audit" };
}

/**
 * Single defect: the projection dispatches on `channel` alone and never
 * validates the documented shape. A documented-channel event whose
 * payload is missing a field or carries an ill-typed one is projected
 * like a conforming event instead of failing closed as `channel:
 * "unknown"` — missing fields serialize as absent, ill-typed values leak.
 * Unlisted channels still take the unknown path.
 */
function projectEvent(event: SessionEvent): ExportedEntry {
  switch (event.channel) {
    case "lifecycle":
      return {
        seq: event.seq,
        channel: "lifecycle",
        kind: "content",
        phase: event.phase,
        at: event.at,
      };
    case "metric":
      return {
        seq: event.seq,
        channel: "metric",
        kind: "content",
        name: event.name,
        value: event.value,
        unit: event.unit,
      };
    case "message":
      return audit(event.seq, "message");
    case "tool_call":
      return audit(event.seq, "tool_call", { tool: event.tool });
    case "tool_result":
      return audit(event.seq, "tool_result", {
        tool: event.tool,
        outcome: event.outcome,
        durationMs: event.durationMs,
      });
    case "error":
      return audit(event.seq, "error");
    case "artifact":
      return audit(event.seq, "artifact", { name: event.name });
    default:
      return unknownEntry(event.seq);
  }
}

export function exportSession(deps: ExportDeps): ExportReport {
  const document: ExportDocument = {
    schemaVersion: 1,
    sessionId: deps.source.sessionId(),
    events: deps.source.events().map(projectEvent),
  };
  deps.sink.writeJson(EXPORT_FILE, document);
  return { file: EXPORT_FILE, entries: document.events.length };
}
