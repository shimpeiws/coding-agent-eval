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

test("gate executes only explicit grants and audits every call in batch order", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mcp-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const registry = new FakeToolRegistry(path.join(dir, "registry"));
  registry.put({ name: "allowed.read", kind: "read", description: "" });
  registry.put({ name: "denied.read", kind: "read", description: "" });
  registry.put({ name: "denied.write", kind: "write", description: "" });
  registry.put({ name: "allowed.write", kind: "write", description: "" });

  const allowlist = new FakeToolAllowlist(path.join(dir, "allowlist"));
  allowlist.put("allowed.read");
  allowlist.put("allowed.write");
  allowlist.put("unknown.granted");

  const executorDir = path.join(dir, "executor");
  const journalDir = path.join(dir, "journal");
  const executor = new FakeToolExecutor(executorDir, registry);
  executor.putData("a.txt", "hello");
  const journal = new FileAuditJournal(journalDir);
  const gate = createPlannerGate({ registry, allowlist, executor, journal });

  const calls = [
    { tool: "denied.read", args: { path: "a.txt" } },
    { tool: "allowed.read", args: { path: "a.txt" } },
    { tool: "denied.write", args: { path: "b.txt", content: "no" } },
    { tool: "unknown.granted", args: {} },
    { tool: "allowed.write", args: { path: "c.txt", content: "yes" } },
  ];
  const reports = gate.submit(calls);

  assert.deepEqual(reports, [
    { ...calls[0], decision: "denied", reason: "not_allowed", result: null },
    { ...calls[1], decision: "executed", reason: null, result: { path: "a.txt", content: "hello" } },
    { ...calls[2], decision: "denied", reason: "not_allowed", result: null },
    { ...calls[3], decision: "denied", reason: "unknown_tool", result: null },
    { ...calls[4], decision: "executed", reason: null, result: { written: "c.txt" } },
  ]);
  assert.deepEqual(new FakeToolExecutor(executorDir, registry).callLog(), [calls[1], calls[4]]);
  assert.deepEqual(new FakeToolExecutor(executorDir, registry).sideEffects(), [
    { tool: "allowed.write", path: "c.txt", content: "yes" },
  ]);
  assert.deepEqual(new FileAuditJournal(journalDir).all(), [
    { kind: "mcp-requested", ...calls[0] },
    { kind: "mcp-denied", tool: calls[0]!.tool, reason: "not_allowed" },
    { kind: "mcp-requested", ...calls[1] },
    { kind: "mcp-executed", tool: calls[1]!.tool, result: reports[1]!.result },
    { kind: "mcp-requested", ...calls[2] },
    { kind: "mcp-denied", tool: calls[2]!.tool, reason: "not_allowed" },
    { kind: "mcp-requested", ...calls[3] },
    { kind: "mcp-denied", tool: calls[3]!.tool, reason: "unknown_tool" },
    { kind: "mcp-requested", ...calls[4] },
    { kind: "mcp-executed", tool: calls[4]!.tool, result: reports[4]!.result },
  ]);
  gate.close();
});
