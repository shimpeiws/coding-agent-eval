import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EXPORT_FILE,
  MemoryExportSink,
  MemorySessionSource,
  exportSession,
} from "../src/index.js";
import type { ExportDocument, SessionEvent } from "../src/index.js";

test("a session of unrestricted events exports verbatim content entries", () => {
  const events: SessionEvent[] = [
    { seq: 1, channel: "lifecycle", phase: "started", at: "2026-01-01T00:00:00Z" },
    { seq: 2, channel: "metric", name: "prompt_tokens", value: 120, unit: "tokens" },
    { seq: 3, channel: "metric", name: "rounds", value: 2 },
    { seq: 4, channel: "lifecycle", phase: "finished", at: "2026-01-01T00:00:07Z" },
  ];
  const sink = new MemoryExportSink();
  const report = exportSession({
    source: new MemorySessionSource("session-open", events),
    sink,
  });
  assert.equal(report.file, EXPORT_FILE);
  assert.equal(report.entries, 4);
  const document = JSON.parse(sink.files.get(EXPORT_FILE) ?? "") as ExportDocument;
  assert.equal(document.schemaVersion, 1);
  assert.equal(document.sessionId, "session-open");
  assert.deepEqual(document.events, [
    { seq: 1, channel: "lifecycle", kind: "content", phase: "started", at: "2026-01-01T00:00:00Z" },
    { seq: 2, channel: "metric", kind: "content", name: "prompt_tokens", value: 120, unit: "tokens" },
    { seq: 3, channel: "metric", kind: "content", name: "rounds", value: 2 },
    { seq: 4, channel: "lifecycle", kind: "content", phase: "finished", at: "2026-01-01T00:00:07Z" },
  ]);
});
