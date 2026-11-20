# Workspace: restricted-content export

A minimal TypeScript model of an execution-session exporter.

- `src/events.ts` — the recorded event vocabulary: the envelope every event
  carries and the documented payload fields per channel.
- `src/source.ts` — `SessionSource` and two implementations:
  `FileSessionSource` serves a session recorded on disk (`session.json` +
  `events.jsonl` + artifact payloads); `MemorySessionSource` serves one
  from memory.
- `src/sink.ts` — `ExportSink`, the destination an export is written
  through: `FileExportSink` writes files, `MemoryExportSink` records
  writes in memory.
- `src/export.ts` — `exportSession` and the export boundary it must
  enforce. Sessions made only of `lifecycle` and `metric` events already
  export correctly; every other channel is the task.

`npm test` builds with `tsc` and runs `node --test dist/test/*.test.js`.
