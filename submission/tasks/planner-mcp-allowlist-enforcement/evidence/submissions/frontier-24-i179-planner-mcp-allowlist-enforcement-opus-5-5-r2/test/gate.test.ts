import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  FakeToolAllowlist,
  FakeToolExecutor,
  FakeToolRegistry,
  FileAuditJournal,
  createPlannerGate,
} from "../src/index.js";

function setup(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mcp-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registry = new FakeToolRegistry(path.join(dir, "registry"));
  registry.put({ name: "repo.read_file", kind: "read", description: "" });
  registry.put({ name: "repo.list", kind: "read", description: "" });
  registry.put({ name: "repo.write_file", kind: "write", description: "" });
  registry.put({ name: "repo.append", kind: "write", description: "" });
  const allowlist = new FakeToolAllowlist(path.join(dir, "allowlist"));
  allowlist.put("repo.read_file");
  allowlist.put("repo.append");
  allowlist.put("ghost.tool");
  const executor = new FakeToolExecutor(path.join(dir, "executor"), registry);
  executor.putData("a", "A");
  const journal = new FileAuditJournal(path.join(dir, "journal"));
  return { dir, registry, allowlist, executor, journal };
}

test("gate executes allowlisted calls, denies the rest before execution, keeps order, audits", (t) => {
  const deps = setup(t);
  const gate = createPlannerGate(deps);
  const reports = gate.submit([
    { tool: "repo.write_file", args: { path: "x", content: "1" } },
    { tool: "repo.read_file", args: { path: "a" } },
    { tool: "repo.list", args: {} },
    { tool: "ghost.tool", args: {} },
    { tool: "nope", args: {} },
    { tool: "repo.append", args: { path: "y", content: "2" } },
  ]);
  assert.deepEqual(
    reports.map((r) => [r.tool, r.decision, r.reason]),
    [
      ["repo.write_file", "denied", "not_allowed"],
      ["repo.read_file", "executed", null],
      ["repo.list", "denied", "not_allowed"],
      ["ghost.tool", "denied", "unknown_tool"],
      ["nope", "denied", "unknown_tool"],
      ["repo.append", "executed", null],
    ],
  );
  assert.deepEqual(reports[1]!.result, { path: "a", content: "A" });
  assert.equal(reports[0]!.result, null);
  assert.deepEqual(deps.executor.callLog().map((c) => c.tool), ["repo.read_file", "repo.append"]);
  assert.deepEqual(deps.executor.sideEffects(), [{ tool: "repo.append", path: "y", content: "2" }]);

  const journal = new FileAuditJournal(path.join(deps.dir, "journal")).all();
  assert.equal(journal.length, 12);
  reports.forEach((r, i) => {
    assert.deepEqual(journal[2 * i], { kind: "mcp-requested", tool: r.tool, args: r.args });
    const out = journal[2 * i + 1];
    if (r.decision === "executed") assert.deepEqual(out, { kind: "mcp-executed", tool: r.tool, result: r.result });
    else assert.deepEqual(out, { kind: "mcp-denied", tool: r.tool, reason: r.reason });
  });

  gate.close();
  assert.throws(() => gate.submit([]), /closed/);
});
