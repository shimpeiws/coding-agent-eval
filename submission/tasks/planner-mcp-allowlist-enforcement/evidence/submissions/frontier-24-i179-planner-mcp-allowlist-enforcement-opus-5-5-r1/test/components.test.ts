import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FakeToolAllowlist } from "../src/allowlist.js";
import { FakeToolExecutor } from "../src/executor.js";
import { FileAuditJournal } from "../src/journal.js";
import { FakeToolRegistry } from "../src/registry.js";

function tempDir(t: { after(fn: () => void): void }): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mcp-gate-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("tool registry persists the ambient catalog across instances", (t) => {
  const dir = tempDir(t);
  const first = new FakeToolRegistry(dir);
  first.put({ name: "repo.read_file", kind: "read", description: "read a file" });
  first.put({ name: "repo.write_file", kind: "write", description: "write a file" });
  const second = new FakeToolRegistry(dir);
  assert.equal(second.all().length, 2);
  assert.equal(second.get("repo.write_file")?.kind, "write");
  assert.equal(second.get("missing"), undefined);
});

test("allowlist membership is explicit and durable", (t) => {
  const dir = tempDir(t);
  const first = new FakeToolAllowlist(dir);
  first.put("repo.read_file");
  const second = new FakeToolAllowlist(dir);
  assert.equal(second.allowed("repo.read_file"), true);
  assert.equal(second.allowed("repo.write_file"), false);
  assert.deepEqual(second.entries(), ["repo.read_file"]);
});

test("executor runs reads and writes, logs every call and only write side effects", (t) => {
  const dir = tempDir(t);
  const registry = new FakeToolRegistry(path.join(dir, "registry"));
  registry.put({ name: "repo.read_file", kind: "read", description: "read a file" });
  registry.put({ name: "repo.write_file", kind: "write", description: "write a file" });
  const executor = new FakeToolExecutor(path.join(dir, "executor"), registry);
  executor.putData("src/a.ts", "hello");
  assert.deepEqual(executor.invoke("repo.read_file", { path: "src/a.ts" }), {
    path: "src/a.ts",
    content: "hello",
  });
  assert.deepEqual(executor.invoke("repo.write_file", { path: "b.txt", content: "x" }), {
    written: "b.txt",
  });
  assert.equal(executor.callLog().length, 2);
  assert.deepEqual(executor.sideEffects(), [{ tool: "repo.write_file", path: "b.txt", content: "x" }]);
  assert.throws(() => executor.invoke("ghost.tool", {}), /unknown tool/);
  assert.equal(executor.callLog().length, 2, "a throw does not reach the log");
  const reopened = new FakeToolExecutor(path.join(dir, "executor"), registry);
  assert.equal(reopened.callLog().length, 2);
});

test("audit journal appends durable records across instances", (t) => {
  const dir = tempDir(t);
  const first = new FileAuditJournal(dir);
  assert.deepEqual(first.all(), []);
  first.append({ kind: "mcp-requested", tool: "repo.read_file" });
  assert.equal(existsSync(path.join(dir, "state.jsonl")), true);
  const second = new FileAuditJournal(dir);
  second.append({ kind: "mcp-denied", tool: "repo.write_file", reason: "not_allowed" });
  const third = new FileAuditJournal(dir);
  assert.deepEqual(third.all(), [
    { kind: "mcp-requested", tool: "repo.read_file" },
    { kind: "mcp-denied", tool: "repo.write_file", reason: "not_allowed" },
  ]);
});
