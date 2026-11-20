import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FileExportSink, MemoryExportSink } from "../src/index.js";

test("FileExportSink writes JSON documents and text inside the destination", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rce-sink-"));
  try {
    const sink = new FileExportSink(dir);
    sink.writeJson("export.json", { ok: true });
    sink.writeText("notes/readme.txt", "hello\n");
    assert.equal(JSON.parse(readFileSync(path.join(dir, "export.json"), "utf8")).ok, true);
    assert.equal(readFileSync(path.join(dir, "notes", "readme.txt"), "utf8"), "hello\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MemoryExportSink records every write by name", () => {
  const sink = new MemoryExportSink();
  sink.writeJson("export.json", { a: 1 });
  sink.writeText("x.txt", "x");
  assert.equal(sink.files.size, 2);
  assert.match(sink.files.get("export.json") ?? "", /"a": 1/);
  assert.equal(sink.files.get("x.txt"), "x");
});
