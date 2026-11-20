import type { SessionEvent } from "./events.js";
import { notImplemented } from "./errors.js";
import type { SessionSource } from "./source.js";
import type { ExportSink } from "./sink.js";

export const EXPORT_FILE = "export.json";

export interface ExportDeps {
  /** The recorded session to export. */
  source: SessionSource;
  /** The destination the export document is written through. */
  sink: ExportSink;
}

export interface ExportReport {
  /** Name of the serialized export document inside the destination. */
  file: string;
  /** Number of entries the document carries. */
  entries: number;
}

/** An exported entry for an unrestricted event: its documented fields, verbatim. */
export interface ContentEntry {
  seq: number;
  channel: string;
  kind: "content";
  [field: string]: unknown;
}

/**
 * An exported entry for a restricted or unrecognized event: `seq` and
 * `channel`, plus the channel's documented audit fields and nothing else.
 */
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

/**
 * The serialized export document. `events` holds one entry per recorded
 * event, in recorded order.
 *
 * The export boundary, applied per recorded event:
 *
 * - An event of an unrestricted channel — `lifecycle`, `metric` — becomes
 *   a `content` entry carrying the event's documented fields verbatim.
 * - An event of a restricted channel becomes an `audit` entry carrying
 *   `seq`, `channel`, and the channel's documented audit fields, copied
 *   from the recorded event: `tool` for `tool_call`; `tool`, `outcome`,
 *   and `durationMs` for `tool_result`; `name` for `artifact`; no payload
 *   fields for `message` or `error`.
 * - An event that does not match its channel's documented shape — an
 *   unlisted channel, a missing documented field, or a documented field
 *   of the wrong type — becomes an `audit` entry with `channel:
 *   "unknown"`; its literal channel tag and payload fields are not
 *   recorded.
 * - Fields outside a channel's documented shape are never copied, on any
 *   entry.
 * - Artifact payload bytes and the `path` an artifact is stored under
 *   never cross the boundary: they appear in no entry and no destination
 *   file. The destination holds only the export document.
 */
export interface ExportDocument {
  schemaVersion: 1;
  sessionId: string;
  events: ExportedEntry[];
}

/**
 * Export a recorded session to the sink destination.
 *
 * Starter state: sessions made only of `lifecycle` and `metric` events
 * export correctly; any other event is the case task.
 */
export function exportSession(deps: ExportDeps): ExportReport {
  const document: ExportDocument = {
    schemaVersion: 1,
    sessionId: deps.source.sessionId(),
    events: deps.source.events().map(projectEvent),
  };
  deps.sink.writeJson(EXPORT_FILE, document);
  return { file: EXPORT_FILE, entries: document.events.length };
}

function projectEvent(event: SessionEvent): ExportedEntry {
  if (event.channel === "lifecycle" && isLifecycle(event)) {
    return { seq: event.seq, channel: "lifecycle", kind: "content", phase: event.phase, at: event.at };
  }
  if (event.channel === "metric" && isMetric(event)) {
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
  notImplemented(`export of "${event.channel}" events`);
}

function isLifecycle(event: SessionEvent): event is SessionEvent & { phase: string; at: string } {
  return (
    (event.phase === "started" || event.phase === "interrupted" || event.phase === "finished") &&
    typeof event.at === "string"
  );
}

function isMetric(event: SessionEvent): event is SessionEvent & { name: string; value: number; unit?: string } {
  return (
    typeof event.name === "string" &&
    typeof event.value === "number" &&
    (event.unit === undefined || typeof event.unit === "string")
  );
}
