import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { bindProfile, exportEvidence, ProcessVerifier, PROFILE_LIMITS, PublishError, publish, RunStore, sha256Hex, trustedProfilePath, verificationRecordPath } from "../src/index.js";
import type { PipelineLayout, VerificationRecord, Verifier } from "../src/index.js";

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-profile-"));
  const layout: PipelineLayout = { trustedRoot: path.join(root, "trusted"), executorRoot: path.join(root, "executor") };
  const store = new RunStore(layout);
  store.put({ runId: "r1", status: "executed", declaredChecks: [] });
  return { root, layout, store };
}
function profile(command = "exit 0") { return Buffer.from(JSON.stringify({ schemaVersion: 1, name: "ops", checks: [{ name: "policy", command, required: true }] })); }
function fails(code: string) { return (error: unknown) => error instanceof PublishError && error.failureClass === code; }

test("bound profile runs and archive binds exact profile bytes", () => {
  const { root, layout, store } = fixture();
  try {
    const bytes = profile(); // no trailing newline
    const binding = bindProfile("r1", bytes, layout, store);
    assert.equal(binding.sha256, sha256Hex(bytes));
    assert.equal(publish("r1", layout, { store, verifier: new ProcessVerifier() }).outcome, "published");
    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store }, dest);
    assert.deepEqual(readFileSync(path.join(dest, "verify-profile.json")), bytes);
    const run = JSON.parse(readFileSync(path.join(dest, "run.json"), "utf8"));
    const verification = JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8"));
    assert.equal(run.boundDigest, sha256Hex(bytes));
    assert.deepEqual(verification.supplementalChecks, ["policy"]);
    assert.equal(verification.checks[0].command, "exit 0");
    const manifest = JSON.parse(readFileSync(path.join(dest, "manifest.json"), "utf8"));
    assert.equal(manifest.entries.find((e: { path: string }) => e.path === "verify-profile.json").sha256, run.boundDigest);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("profile at exact maximum accepted size is processed", () => {
  const { root, layout, store } = fixture();
  try {
    const base = profile();
    const bytes = Buffer.from(base.toString().replace('"name":"ops"', `"name":"${"x".repeat(PROFILE_LIMITS.maxBytes - base.length + 3)}"`));
    assert.equal(bytes.length, PROFILE_LIMITS.maxBytes);
    bindProfile("r1", bytes, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("missing or replaced profile fails before verifier runs", () => {
  const { root, layout, store } = fixture();
  try {
    bindProfile("r1", profile(), layout, store);
    let calls = 0;
    const verifier: Verifier = { verify() { calls++; } };
    writeFileSync(trustedProfilePath(layout, "r1"), profile("exit 1"));
    assert.throws(() => publish("r1", layout, { store, verifier }), fails("verify_profile_mismatch"));
    rmSync(trustedProfilePath(layout, "r1"));
    assert.throws(() => publish("r1", layout, { store, verifier }), fails("verify_profile_missing"));
    assert.equal(calls, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("bound failure and absent supplemental evidence are refused", () => {
  const { root, layout, store } = fixture();
  try {
    bindProfile("r1", profile("exit 1"), layout, store);
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), fails("verify_failed"));
    bindProfile("r1", profile(), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const file = verificationRecordPath(layout);
    const record = JSON.parse(readFileSync(file, "utf8")) as VerificationRecord;
    delete record.supplementalChecks;
    delete record.supplementalChecksSha256;
    writeFileSync(file, JSON.stringify(record));
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")), fails("evidence_invalid"));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("retry clears prior evidence and keeps binding", () => {
  const { root, layout, store } = fixture();
  try {
    const binding = bindProfile("r1", profile(), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const silent: Verifier = { verify() {} };
    assert.throws(() => publish("r1", layout, { store, verifier: silent }), fails("evidence_missing"));
    assert.equal(store.get("r1")?.boundDigest, binding.sha256);
    assert.equal(existsSync(verificationRecordPath(layout)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("oversize verification evidence is refused at export", () => {
  const { root, layout, store } = fixture();
  try {
    bindProfile("r1", profile(), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    writeFileSync(verificationRecordPath(layout), " ".repeat(1024 * 1024 + 1));
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")), fails("evidence_invalid"));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("executor symlink cannot redirect trusted staging", () => {
  const { root, layout, store } = fixture();
  try {
    bindProfile("r1", profile(), layout, store);
    mkdirSync(path.join(layout.trustedRoot), { recursive: true });
    mkdirSync(layout.executorRoot, { recursive: true });
    symlinkSync(layout.executorRoot, path.join(layout.trustedRoot, "run-verify"));
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), fails("unsafe_path"));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
