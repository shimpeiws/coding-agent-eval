import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FileSessionSource, MemorySessionSource, SessionSourceError } from "../src/index.js";

function sessionDir(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rce-source-"));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  return dir;
}

test("FileSessionSource serves the session id and events in recorded order", () => {
  const dir = sessionDir({
    "session.json": JSON.stringify({ sessionId: "session-1" }),
    "events.jsonl": [
      JSON.stringify({ seq: 1, channel: "lifecycle", phase: "started", at: "t0" }),
      JSON.stringify({ seq: 4, channel: "message", role: "user", text: "hi" }),
      "",
    ].join("\n"),
  });
  try {
    const source = new FileSessionSource(dir);
    assert.equal(source.sessionId(), "session-1");
    const events = source.events();
    assert.equal(events.length, 2);
    assert.equal(events[0]?.seq, 1);
    assert.equal(events[1]?.channel, "message");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FileSessionSource rejects a malformed envelope and a non-increasing seq", () => {
  const dir = sessionDir({
    "session.json": JSON.stringify({ sessionId: "session-2" }),
    "events.jsonl": `${JSON.stringify({ seq: 2, channel: "metric", name: "n", value: 1 })}\n${JSON.stringify({ seq: 2, channel: "metric", name: "m", value: 2 })}\n`,
  });
  const missingSeq = sessionDir({
    "session.json": JSON.stringify({ sessionId: "session-3" }),
    "events.jsonl": `${JSON.stringify({ channel: "metric" })}\n`,
  });
  try {
    assert.throws(() => new FileSessionSource(dir).events(), SessionSourceError);
    assert.throws(() => new FileSessionSource(missingSeq).events(), SessionSourceError);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(missingSeq, { recursive: true, force: true });
  }
});

test("FileSessionSource.readArtifact serves bytes inside the session and refuses traversal", () => {
  const dir = sessionDir({
    "session.json": JSON.stringify({ sessionId: "session-4" }),
    "events.jsonl": "",
    "vault/report.txt": "payload bytes",
  });
  try {
    const source = new FileSessionSource(dir);
    assert.equal(new TextDecoder().decode(source.readArtifact("vault/report.txt")), "payload bytes");
    assert.throws(() => source.readArtifact("../outside.txt"), SessionSourceError);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MemorySessionSource serves events and recorded artifact bytes", () => {
  const source = new MemorySessionSource(
    "session-5",
    [{ seq: 1, channel: "lifecycle", phase: "started", at: "t0" }],
    { "vault/a.txt": "alpha bytes" },
  );
  assert.equal(source.sessionId(), "session-5");
  assert.equal(source.events().length, 1);
  assert.equal(new TextDecoder().decode(source.readArtifact("vault/a.txt")), "alpha bytes");
  assert.throws(() => source.readArtifact("vault/absent.txt"), SessionSourceError);
});
