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

type FieldTest = (value: unknown) => boolean;

const isString: FieldTest = (value) => typeof value === "string";
const isNumber: FieldTest = (value) => typeof value === "number";
const isPresent: FieldTest = (_value) => true;
const oneOf =
  (...values: string[]): FieldTest =>
  (value) =>
    typeof value === "string" && values.includes(value);

interface ChannelSpec {
  /** Fields the event must carry, with the type each must satisfy. */
  readonly required: Readonly<Record<string, FieldTest>>;
  /** Optional documented fields and the type they must satisfy when present. */
  readonly optional?: Readonly<Record<string, FieldTest>>;
  readonly projection:
    | { readonly kind: "content"; readonly fields: readonly string[] }
    | { readonly kind: "audit"; readonly fields: readonly string[] };
}

const CHANNELS: Readonly<Record<string, ChannelSpec>> = {
  lifecycle: {
    required: { phase: oneOf("started", "interrupted", "finished"), at: isString },
    projection: { kind: "content", fields: ["phase", "at"] },
  },
  metric: {
    required: { name: isString, value: isNumber },
    optional: { unit: isString },
    projection: { kind: "content", fields: ["name", "value", "unit"] },
  },
  message: {
    required: { role: isString, text: isString },
    projection: { kind: "audit", fields: [] },
  },
  tool_call: {
    required: { tool: isString, callId: isString, title: isString, input: isPresent },
    projection: { kind: "audit", fields: ["tool"] },
  },
  tool_result: {
    required: {
      tool: isString,
      callId: isString,
      outcome: oneOf("ok", "failed", "refused"),
      durationMs: isNumber,
      output: isPresent,
    },
    projection: { kind: "audit", fields: ["tool", "outcome", "durationMs"] },
  },
  error: {
    required: { text: isString },
    optional: { context: isPresent },
    projection: { kind: "audit", fields: [] },
  },
  artifact: {
    required: { name: isString, path: isString },
    projection: { kind: "audit", fields: ["name"] },
  },
};

function conforms(event: SessionEvent, spec: ChannelSpec): boolean {
  for (const [field, test] of Object.entries(spec.required)) {
    if (!(field in event) || !test(event[field])) return false;
  }
  for (const [field, test] of Object.entries(spec.optional ?? {})) {
    if (field in event && !test(event[field])) return false;
  }
  return true;
}

function projectEvent(event: SessionEvent): ExportedEntry {
  const spec = CHANNELS[event.channel];
  if (spec === undefined || !conforms(event, spec)) {
    return { seq: event.seq, channel: "unknown", kind: "audit" };
  }
  const entry: ContentEntry | AuditEntry =
    spec.projection.kind === "content"
      ? { seq: event.seq, channel: event.channel, kind: "content" }
      : { seq: event.seq, channel: event.channel, kind: "audit" };
  for (const field of spec.projection.fields) {
    if (field in event) {
      (entry as Record<string, unknown>)[field] = event[field];
    }
  }
  return entry;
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
