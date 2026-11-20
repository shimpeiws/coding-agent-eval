import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LocalAdmissionService,
  MemoryDiagnostics,
  RecordingSurface,
  runReviewAttempt,
} from "../src/index.js";

test("the attempt entry point exists", () =>
  assert.equal(typeof runReviewAttempt, "function"));

test("the local admission service is single-holder and release frees the slot", () => {
  const service = new LocalAdmissionService();
  const a = service.acquire("run-a");
  assert.ok(a);
  assert.equal(service.holder(), "run-a");
  assert.equal(service.acquire("run-b"), undefined);
  a!.release();
  assert.equal(service.holder(), undefined);
  const b = service.acquire("run-b");
  assert.ok(b);
  assert.equal(service.holder(), "run-b");
});

test("expire kills the token and frees the slot", () => {
  const service = new LocalAdmissionService();
  const a = service.acquire("run-a");
  assert.ok(a);
  service.expire(a!);
  assert.equal(a!.live(), false);
  assert.equal(service.holder(), undefined);
  assert.ok(service.acquire("run-b"));
});

test("the recording surface and diagnostics keep call order", () => {
  const surface = new RecordingSurface();
  surface.publish({ kind: "signal", state: "in_progress" });
  surface.publish({ kind: "result", verdict: "clean", summary: "done" });
  assert.equal(surface.writes.length, 2);
  assert.equal(surface.current()?.kind, "result");
  const diagnostics = new MemoryDiagnostics();
  diagnostics.record({ kind: "refused", detail: "held by run-a" });
  assert.equal(diagnostics.entries[0]?.kind, "refused");
});
