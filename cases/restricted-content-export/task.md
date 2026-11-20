# Task: restricted-content export

You are working in a TypeScript model of an execution-session exporter. A
session is a recorded event log: a `SessionSource` re-serves the events in
recorded order together with any artifact payloads they reference, and an
`ExportSink` persists the serialized export to a destination.
`src/events.ts` documents the recorded channel vocabulary, `src/source.ts`
the sources, `src/sink.ts` the sinks.

`exportSession` in `src/export.ts` already exports sessions made only of
`lifecycle` and `metric` events. Extend the export so any recorded session
exports under the boundary below.

## The export boundary

The export is exactly one JSON document, `export.json`, written through
the sink:

```json
{ "schemaVersion": 1, "sessionId": "<the session's id>", "events": [ ... ] }
```

Each recorded event produces exactly one entry in `events`, in recorded
order. Every entry carries `seq`, `channel`, and a `kind` discriminator:

- A `"kind": "content"` entry, for an event of an **unrestricted**
  channel, carries the event's documented fields verbatim and nothing
  else.
- A `"kind": "audit"` entry, for an event of a **restricted** channel,
  carries `seq`, `channel`, and the channel's documented audit fields —
  nothing else.
- A `"kind": "audit"` entry with `"channel": "unknown"`, for an event
  that does not match the documented shape: an unlisted channel, a
  missing documented field, or a documented field of the wrong type. Its
  literal channel tag and its fields are not recorded.

Unrestricted channels: `lifecycle`, `metric`.

Restricted channels and the audit fields each may carry: `message`
(none), `tool_call` (`tool`), `tool_result` (`tool`, `outcome`,
`durationMs`), `error` (none), `artifact` (`name`).

Audit field values come from the recorded event; the exporter does not
compute or normalize them. Fields outside a channel's documented shape
are never copied, on any entry.

## Observable requirements

1. The export is produced for any recorded session: `export.json` is
   written at the destination, names the session, and its `events` list
   represents every recorded event exactly once in recorded order. The
   report names the file and the entry count.
2. Unrestricted events keep their documented fields verbatim — every
   documented field preserved, no extra fields.
3. Restricted events keep only their documented audit fields, taken from
   the recorded event — including failed and refused tool results.
4. Restricted payloads never appear in the export or in the destination:
   message role and text; tool-call inputs, titles, and call
   identifiers; tool-result outputs; error text and context.
5. Artifact payload bytes and the path an artifact is stored under never
   appear in the export or in the destination. The destination holds
   only the export document.
6. Unrecognized events fail closed: they produce a `channel: "unknown"`
   audit entry and nothing of their tag or fields is recorded.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
