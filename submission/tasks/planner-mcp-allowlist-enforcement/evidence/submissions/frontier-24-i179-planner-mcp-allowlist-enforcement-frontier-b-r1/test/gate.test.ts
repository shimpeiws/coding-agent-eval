import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeToolAllowlist } from "../src/allowlist.js";
import { FakeToolExecutor } from "../src/executor.js";
import { createPlannerGate } from "../src/gate.js";
import { FileAuditJournal } from "../src/journal.js";
import { FakeToolRegistry } from "../src/registry.js";

test("gate executes only explicit grants and audits each ordered decision", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mcp-gate-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const registry = new FakeToolRegistry(path.join(dir, "registry"));
  registry.put({ name: "read.granted", kind: "read", description: "" });
  registry.put({ name: "write.denied", kind: "write", description: "" });
  registry.put({ name: "read.denied", kind: "read", description: "" });
  registry.put({ name: "write.granted", kind: "write", description: "" });
  const allowlist = new FakeToolAllowlist(path.join(dir, "allowlist"));
  allowlist.put("read.granted");
  allowlist.put("write.granted");
  allowlist.put("missing.granted");
  const executor = new FakeToolExecutor(path.join(dir, "executor"), registry);
  executor.putData("a.txt", "hello");
  const journalDir = path.join(dir, "journal");
  const journal = new FileAuditJournal(journalDir);
  const gate = createPlannerGate({ registry, allowlist, executor, journal });

  const calls = [
    { tool: "read.granted", args: { path: "a.txt" } },
    { tool: "write.denied", args: { path: "b.txt", content: "blocked" } },
    { tool: "missing.granted", args: {} },
    { tool: "read.denied", args: { path: "a.txt" } },
    { tool: "write.granted", args: { path: "c.txt", content: "saved" } },
  ];
  const reports = gate.submit(calls);

  assert.deepEqual(reports, [
    { ...calls[0], decision: "executed", reason: null, result: { path: "a.txt", content: "hello" } },
    { ...calls[1], decision: "denied", reason: "not_allowed", result: null },
    { ...calls[2], decision: "denied", reason: "unknown_tool", result: null },
    { ...calls[3], decision: "denied", reason: "not_allowed", result: null },
    { ...calls[4], decision: "executed", reason: null, result: { written: "c.txt" } },
  ]);
  assert.deepEqual(executor.callLog(), [calls[0], calls[4]]);
  assert.deepEqual(executor.sideEffects(), [
    { tool: "write.granted", path: "c.txt", content: "saved" },
  ]);
  assert.deepEqual(new FileAuditJournal(journalDir).all(), [
    { kind: "mcp-requested", ...calls[0] },
    { kind: "mcp-executed", tool: "read.granted", result: reports[0]?.result },
    { kind: "mcp-requested", ...calls[1] },
    { kind: "mcp-denied", tool: "write.denied", reason: "not_allowed" },
    { kind: "mcp-requested", ...calls[2] },
    { kind: "mcp-denied", tool: "missing.granted", reason: "unknown_tool" },
    { kind: "mcp-requested", ...calls[3] },
    { kind: "mcp-denied", tool: "read.denied", reason: "not_allowed" },
    { kind: "mcp-requested", ...calls[4] },
    { kind: "mcp-executed", tool: "write.granted", result: reports[4]?.result },
  ]);
});
