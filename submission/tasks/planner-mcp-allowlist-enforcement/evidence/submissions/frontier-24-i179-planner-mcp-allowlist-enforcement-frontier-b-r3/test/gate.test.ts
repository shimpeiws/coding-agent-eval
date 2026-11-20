import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createPlannerGate,
  FakeToolAllowlist,
  FakeToolExecutor,
  FakeToolRegistry,
  FileAuditJournal,
} from "../src/index.js";

test("gate executes only granted tools and audits every ordered decision", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mcp-gate-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const registry = new FakeToolRegistry(path.join(dir, "registry"));
  registry.put({ name: "read.allowed", kind: "read", description: "" });
  registry.put({ name: "read.denied", kind: "read", description: "" });
  registry.put({ name: "write.allowed", kind: "write", description: "" });
  registry.put({ name: "write.denied", kind: "write", description: "" });

  const allowlist = new FakeToolAllowlist(path.join(dir, "allowlist"));
  allowlist.put("read.allowed");
  allowlist.put("write.allowed");
  allowlist.put("unknown.granted");

  const executor = new FakeToolExecutor(path.join(dir, "executor"), registry);
  executor.putData("a.txt", "hello");
  const journalDir = path.join(dir, "journal");
  const journal = new FileAuditJournal(journalDir);
  const gate = createPlannerGate({ registry, allowlist, executor, journal });
  const calls = [
    { tool: "read.denied", args: { path: "a.txt" } },
    { tool: "read.allowed", args: { path: "a.txt" } },
    { tool: "write.denied", args: { path: "blocked.txt", content: "no" } },
    { tool: "unknown.granted", args: {} },
    { tool: "write.allowed", args: { path: "ok.txt", content: "yes" } },
  ];

  assert.deepEqual(gate.submit(calls), [
    { ...calls[0], decision: "denied", reason: "not_allowed", result: null },
    { ...calls[1], decision: "executed", reason: null, result: { path: "a.txt", content: "hello" } },
    { ...calls[2], decision: "denied", reason: "not_allowed", result: null },
    { ...calls[3], decision: "denied", reason: "unknown_tool", result: null },
    { ...calls[4], decision: "executed", reason: null, result: { written: "ok.txt" } },
  ]);
  assert.deepEqual(executor.callLog(), [calls[1], calls[4]]);
  assert.deepEqual(executor.sideEffects(), [
    { tool: "write.allowed", path: "ok.txt", content: "yes" },
  ]);
  assert.deepEqual(new FileAuditJournal(journalDir).all(), [
    { kind: "mcp-requested", ...calls[0] },
    { kind: "mcp-denied", tool: "read.denied", reason: "not_allowed" },
    { kind: "mcp-requested", ...calls[1] },
    { kind: "mcp-executed", tool: "read.allowed", result: { path: "a.txt", content: "hello" } },
    { kind: "mcp-requested", ...calls[2] },
    { kind: "mcp-denied", tool: "write.denied", reason: "not_allowed" },
    { kind: "mcp-requested", ...calls[3] },
    { kind: "mcp-denied", tool: "unknown.granted", reason: "unknown_tool" },
    { kind: "mcp-requested", ...calls[4] },
    { kind: "mcp-executed", tool: "write.allowed", result: { written: "ok.txt" } },
  ]);
});
