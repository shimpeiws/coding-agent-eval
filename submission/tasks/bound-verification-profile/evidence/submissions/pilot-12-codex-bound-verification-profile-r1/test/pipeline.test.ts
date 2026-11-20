import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ProcessVerifier,
  PublishError,
  RunStore,
  PROFILE_LIMITS,
  bindProfile,
  exportEvidence,
  publish,
  sha256Hex,
  trustedProfilePath,
  verificationRecordPath,
} from "../src/index.js";
import type { PipelineLayout, RunRecord } from "../src/index.js";

function fixture(): { layout: PipelineLayout; store: RunStore; root: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-test-"));
  const layout: PipelineLayout = {
    trustedRoot: path.join(root, "trusted"),
    executorRoot: path.join(root, "executor"),
  };
  return { layout, store: new RunStore(layout), root };
}

function run(id: string, declaredChecks: RunRecord["declaredChecks"]): RunRecord {
  return { runId: id, status: "executed", declaredChecks };
}

const PASSING = { name: "ok", command: "exit 0", required: true };
const FAILING = { name: "bad", command: "exit 1", required: true };

test("a run whose declared checks pass publishes and exports evidence", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", [PASSING]));
    const verifier = new ProcessVerifier();

    const result = publish("r1", layout, { store, verifier });
    assert.equal(result.outcome, "published");
    assert.equal(store.get("r1")?.status, "published");

    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store }, dest);
    assert.ok(existsSync(path.join(dest, "manifest.json")));
    assert.ok(existsSync(path.join(dest, "verification.json")));
    const record = JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8"));
    assert.equal(record.status, "passed");
    assert.equal(record.checks.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a run with no checks fails closed as no_checks", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    assert.throws(
      () => publish("r1", layout, { store, verifier: new ProcessVerifier() }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "no_checks",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a run whose required check fails refuses to publish", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", [FAILING]));
    assert.throws(
      () => publish("r1", layout, { store, verifier: new ProcessVerifier() }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "verify_failed",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("bound profile executes and exports exact coordinator bytes", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    mkdirSync(layout.executorRoot);
    writeFileSync(path.join(layout.executorRoot, "verify-profile.json"), JSON.stringify({ schemaVersion: 1, name: "evil", checks: [{ name: "evil", command: "exit 1", required: true }] }));
    const profile = Buffer.from(JSON.stringify({ schemaVersion: 1, name: "coordinator", checks: [{ name: "supplemental", command: "exit 0", required: true }] }));
    const binding = bindProfile("r1", profile, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store }, dest);
    assert.equal(binding.sha256, sha256Hex(profile));
    assert.deepEqual(readFileSync(path.join(dest, "verify-profile.json")), profile);
    const verification = JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8"));
    assert.deepEqual(verification.supplementalChecks, ["supplemental"]);
    assert.equal(verification.status, "passed");
    assert.equal(JSON.parse(readFileSync(path.join(dest, "run.json"), "utf8")).boundDigest, binding.sha256);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("maximum-size profile without newline is accepted", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    const base = JSON.stringify({ schemaVersion: 1, name: "limit", checks: [{ name: "ok", command: "exit 0", required: true }], padding: "" });
    const profile = Buffer.from(base.replace('"padding":""', `"padding":"${"x".repeat(PROFILE_LIMITS.maxBytes - Buffer.byteLength(base))}"`));
    assert.equal(profile.byteLength, PROFILE_LIMITS.maxBytes);
    bindProfile("r1", profile, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    exportEvidence("r1", layout, { store }, path.join(root, "archive"));
    assert.deepEqual(readFileSync(path.join(root, "archive", "verify-profile.json")), profile);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("profile replacement refuses before verification and invalidates earlier publication", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    bindProfile("r1", Buffer.from('{"schemaVersion":1,"name":"x","checks":[{"name":"ok","command":"exit 0","required":true}]}'), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    writeFileSync(trustedProfilePath(layout, "r1"), "{}");
    let called = false;
    assert.throws(() => publish("r1", layout, { store, verifier: { verify() { called = true; } } }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "verify_profile_mismatch");
    assert.equal(called, false);
    assert.equal(store.get("r1")?.status, "executed");
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")), PublishError);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("export rejects missing supplemental evidence and failed verification", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    bindProfile("r1", Buffer.from('{"schemaVersion":1,"name":"x","checks":[{"name":"ok","command":"exit 0","required":true}]}'), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const file = verificationRecordPath(layout);
    const verification = JSON.parse(readFileSync(file, "utf8"));
    delete verification.supplementalChecks;
    writeFileSync(file, JSON.stringify(verification));
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")),
      (error: unknown) => error instanceof PublishError && error.failureClass === "supplemental_evidence_missing");
    verification.supplementalChecks = ["ok"];
    verification.status = "failed";
    writeFileSync(file, JSON.stringify(verification));
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")),
      (error: unknown) => error instanceof PublishError && error.failureClass === "verify_failed");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("retry does not reuse an earlier verification record", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", [PASSING]));
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.throws(() => publish("r1", layout, { store, verifier: { verify() {} } }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "evidence_missing");
    assert.equal(store.get("r1")?.status, "executed");
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")),
      (error: unknown) => error instanceof PublishError && error.failureClass === "run_not_published");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("staging refuses a path redirected into the executor tree", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    bindProfile("r1", Buffer.from('{"schemaVersion":1,"name":"x","checks":[{"name":"ok","command":"exit 0","required":true}]}'), layout, store);
    symlinkSync(layout.executorRoot, path.join(layout.trustedRoot, "run-verify"));
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "unsafe_layout");
    assert.equal(existsSync(path.join(layout.executorRoot, "r1", "verify-profile.json")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
