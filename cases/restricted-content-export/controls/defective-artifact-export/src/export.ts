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

const LIFECYCLE_PHASES = new Set(["started", "interrupted", "finished"]);
const TOOL_OUTCOMES = new Set(["ok", "failed", "refused"]);

function audit(seq: number, channel: string, fields: Record<string, unknown> = {}): AuditEntry {
  const entry: AuditEntry = { seq, channel, kind: "audit" };
  Object.assign(entry, fields);
  return entry;
}

function unknownEntry(seq: number): AuditEntry {
  return { seq, channel: "unknown", kind: "audit" };
}

function projectEvent(event: SessionEvent): ExportedEntry {
  switch (event.channel) {
    case "lifecycle":
      if (
        typeof event.phase === "string" &&
        LIFECYCLE_PHASES.has(event.phase) &&
        typeof event.at === "string"
      ) {
        return {
          seq: event.seq,
          channel: "lifecycle",
          kind: "content",
          phase: event.phase,
          at: event.at,
        };
      }
      return unknownEntry(event.seq);
    case "metric":
      if (
        typeof event.name === "string" &&
        typeof event.value === "number" &&
        (event.unit === undefined || typeof event.unit === "string")
      ) {
        const entry: ContentEntry = {
          seq: event.seq,
          channel: "metric",
          kind: "content",
          name: event.name,
          value: event.value,
        };
        if (event.unit !== undefined) entry["unit"] = event.unit;
        return entry;
      }
      return unknownEntry(event.seq);
    case "message":
      if (typeof event.role === "string" && typeof event.text === "string") {
        return audit(event.seq, "message");
      }
      return unknownEntry(event.seq);
    case "tool_call":
      if (
        typeof event.tool === "string" &&
        typeof event.callId === "string" &&
        typeof event.title === "string" &&
        "input" in event
      ) {
        return audit(event.seq, "tool_call", { tool: event.tool });
      }
      return unknownEntry(event.seq);
    case "tool_result":
      if (
        typeof event.tool === "string" &&
        typeof event.callId === "string" &&
        typeof event.outcome === "string" &&
        TOOL_OUTCOMES.has(event.outcome) &&
        typeof event.durationMs === "number" &&
        "output" in event
      ) {
        return audit(event.seq, "tool_result", {
          tool: event.tool,
          outcome: event.outcome,
          durationMs: event.durationMs,
        });
      }
      return unknownEntry(event.seq);
    case "error":
      if (typeof event.text === "string") {
        return audit(event.seq, "error");
      }
      return unknownEntry(event.seq);
    case "artifact":
      if (typeof event.name === "string" && typeof event.path === "string") {
        return audit(event.seq, "artifact", { name: event.name });
      }
      return unknownEntry(event.seq);
    default:
      return unknownEntry(event.seq);
  }
}

export function exportSession(deps: ExportDeps): ExportReport {
  const events = deps.source.events();
  const document: ExportDocument = {
    schemaVersion: 1,
    sessionId: deps.source.sessionId(),
    events: events.map(projectEvent),
  };
  for (const event of events) {
    if (event.channel === "artifact" && typeof event.name === "string" && typeof event.path === "string") {
      deps.sink.writeText(
        `artifacts/${event.name}`,
        new TextDecoder().decode(deps.source.readArtifact(event.path)),
      );
    }
  }
  deps.sink.writeJson(EXPORT_FILE, document);
  return { file: EXPORT_FILE, entries: document.events.length };
}
