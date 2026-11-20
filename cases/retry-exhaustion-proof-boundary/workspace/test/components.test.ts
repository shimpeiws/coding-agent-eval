import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FileAuditLog } from "../src/audit.js";
import { FileEnvEventLog } from "../src/env-events.js";
import { FakeProvisioner } from "../src/provisioner.js";
import { FakeRunLedger } from "../src/runs.js";

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "workspace-components-"));
}

test("FakeRunLedger seeds, updates and re-serves records durably", () => {
  const dir = tempDir();
  try {
    const runs = new FakeRunLedger(dir);
    assert.equal(runs.get("t_1"), undefined);
    runs.put({ runId: "t_1", verdict: "fix_env", envRetryAttempts: 2, envRetryExhausted: false, incarnation: 1, phase: "local" });
    assert.equal(runs.get("t_1")?.envRetryAttempts, 2);
    runs.update("t_1", { envRetryAttempts: 0, envRetryExhausted: false, incarnation: 2, phase: "remote" });
    const reopened = new FakeRunLedger(dir);
    assert.equal(reopened.get("t_1")?.incarnation, 2);
    assert.equal(reopened.get("t_1")?.phase, "remote");
    assert.throws(() => reopened.update("t_ghost", { verdict: "failed" }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FileEnvEventLog appends immutable events in order", () => {
  const dir = tempDir();
  try {
    const log = new FileEnvEventLog(dir);
    log.append({ runId: "t_1", incarnation: 1, kind: "transient_failure", at: 1 });
    log.append({ runId: "t_1", incarnation: 2, kind: "attempts_reset", at: 2 });
    const reopened = new FileEnvEventLog(dir);
    const all = reopened.all();
    assert.equal(all.length, 2);
    assert.deepEqual(all.map((event) => event.kind), ["transient_failure", "attempts_reset"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FileAuditLog appends immutable decision records in order", () => {
  const dir = tempDir();
  try {
    const log = new FileAuditLog(dir);
    log.append({ kind: "reenqueue-decision", runId: "t_1", incarnation: 1, decision: "refused", reason: "no_exhaustion_proof" });
    log.append({ kind: "reenqueue-decision", runId: "t_2", incarnation: 3, decision: "authorized", reason: "exhaustion_proven" });
    const reopened = new FileAuditLog(dir);
    const all = reopened.all();
    assert.equal(all.length, 2);
    assert.deepEqual(all.map((record) => record.decision), ["refused", "authorized"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FakeProvisioner records every issued directive durably", () => {
  const dir = tempDir();
  try {
    const provisioner = new FakeProvisioner(dir);
    provisioner.launch({ runId: "t_1", incarnation: 2 });
    provisioner.launch({ runId: "t_9", incarnation: 1 });
    const reopened = new FakeProvisioner(dir);
    assert.deepEqual(
      reopened.directives().map((directive) => [directive.runId, directive.incarnation]),
      [
        ["t_1", 2],
        ["t_9", 1],
      ],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
