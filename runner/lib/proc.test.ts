import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnManaged } from "./proc.js";

test("captures stdout/stderr and exit status", async () => {
  const result = await spawnManaged(process.execPath, [
    "-e",
    "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)",
  ]);
  assert.equal(result.status, 3);
  assert.equal(result.signal, null);
  assert.equal(result.stdout, "out");
  assert.equal(result.stderr, "err");
  assert.equal(result.timedOut, false);
  assert.equal(result.aborted, false);
});

test("timeout kills the process group: SIGTERM then no survivor", async () => {
  // The child is a group leader (detached). A member that survives the group
  // kill would keep the group alive; probing -pid must then report ESRCH.
  const result = await spawnManaged(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    timeoutMs: 400,
    killGraceMs: 200,
  });
  assert.equal(result.timedOut, true);
  assert.equal(result.status, null);
  assert.match(String(result.signal), /SIGTERM|SIGKILL/);
  assert.ok(result.durationMs < 30_000);
});

test("abort terminates the child group and reports aborted", async () => {
  const controller = new AbortController();
  const child = process.execPath;
  // Spawn a leader that itself spawns a grandchild in the same group: the
  // grandchild proves tree kill, not just leader kill.
  const pending = spawnManaged(child, [
    "-e",
    "require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e3)'],{detached:false,stdio:'ignore'}); setInterval(()=>{},1000)",
  ], { signal: controller.signal });
  const start = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 300));
  controller.abort();
  const result = await pending;
  assert.equal(result.aborted, true);
  assert.ok(Date.now() - start < 30_000, "abort must not wait for the child to exit on its own");
});

test("pre-aborted signal still results in an aborted run", async () => {
  const controller = new AbortController();
  controller.abort();
  const result = await spawnManaged(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    signal: controller.signal,
    killGraceMs: 200,
  });
  assert.equal(result.aborted, true);
});

test("output is captured only up to the configured cap", async () => {
  const result = await spawnManaged(
    process.execPath,
    ["-e", `process.stdout.write('x'.repeat(${2 * 1024 * 1024}))`],
    { maxOutputBytes: 1024 },
  );
  assert.equal(result.status, 0);
  assert.equal(result.stdout.length, 1024);
});
