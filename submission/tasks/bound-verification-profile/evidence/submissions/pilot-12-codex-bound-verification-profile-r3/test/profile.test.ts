import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { bindProfile, exportEvidence, ProcessVerifier, publish, PublishError, RunStore, stagingPath, trustedProfilePath, PROFILE_LIMITS, verificationRecordPath } from "../src/index.js";
import type { PipelineLayout, Verifier, VerifyRequest } from "../src/index.js";

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "profile-test-"));
  const layout: PipelineLayout = { trustedRoot: path.join(root, "trusted"), executorRoot: path.join(root, "executor") };
  const store = new RunStore(layout);
  store.put({ runId: "r1", status: "executed", declaredChecks: [] });
  return { root, layout, store, close: () => rmSync(root, { recursive: true, force: true }) };
}
const profile = Buffer.from(JSON.stringify({ schemaVersion: 1, name: "ci", checks: [{ name: "supplemental", command: "exit 0", required: true }] }));
const fails = (failureClass: string) => (error: unknown) => error instanceof PublishError && error.failureClass === failureClass;

test("bound profile runs, publishes, and exports exact profile bytes", () => {
  const f = fixture();
  try {
    const binding = bindProfile("r1", profile, f.layout, f.store);
    const result = publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() });
    assert.equal(result.outcome, "published");
    const archive = path.join(f.root, "archive");
    exportEvidence("r1", f.layout, { store: f.store }, archive);
    assert.deepEqual(readFileSync(path.join(archive, "verify-profile.json")), profile);
    const run = JSON.parse(readFileSync(path.join(archive, "run.json"), "utf8"));
    const verification = JSON.parse(readFileSync(path.join(archive, "verification.json"), "utf8"));
    assert.equal(run.boundDigest, binding.sha256);
    assert.deepEqual(verification.supplementalChecks, ["supplemental"]);
    assert.equal(verification.status, "passed");
    assert.equal(verification.supplementalChecksSha256, run.supplementalDigest);
  } finally { f.close(); }
});

test("maximum-size profile without a final newline binds exactly", () => {
  const f = fixture();
  try {
    const base = JSON.stringify({ schemaVersion: 1, name: "ci", checks: [{ name: "ok", command: "exit 0", required: true }], padding: "" });
    const bytes = Buffer.from(base.replace('"padding":""', `"padding":"${"x".repeat(PROFILE_LIMITS.maxBytes - Buffer.byteLength(base))}"`));
    assert.equal(bytes.byteLength, PROFILE_LIMITS.maxBytes);
    bindProfile("r1", bytes, f.layout, f.store);
    publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() });
    assert.deepEqual(readFileSync(stagingPath(f.layout, "r1")), bytes);
  } finally { f.close(); }
});

test("missing and replaced staged profiles fail before verification", () => {
  for (const change of ["missing", "replaced"] as const) {
    const f = fixture();
    try {
      bindProfile("r1", profile, f.layout, f.store);
      if (change === "missing") rmSync(stagingPath(f.layout, "r1"));
      else writeFileSync(stagingPath(f.layout, "r1"), "{}");
      let called = false;
      const verifier: Verifier = { verify(_request: VerifyRequest) { called = true; } };
      assert.throws(() => publish("r1", f.layout, { store: f.store, verifier }), fails("verify_profile_binding_invalid"));
      assert.equal(called, false);
    } finally { f.close(); }
  }
});

test("executor-controlled staging link is refused", () => {
  const f = fixture();
  try {
    bindProfile("r1", profile, f.layout, f.store);
    mkdirSync(f.layout.executorRoot, { recursive: true });
    const stage = stagingPath(f.layout, "r1");
    rmSync(stage);
    symlinkSync(trustedProfilePath(f.layout, "r1"), stage);
    assert.throws(() => publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() }), fails("trusted_path_unsafe"));
  } finally { f.close(); }
});

test("retry cannot consume an earlier verification record", () => {
  const f = fixture();
  try {
    bindProfile("r1", profile, f.layout, f.store);
    publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() });
    assert.ok(existsSync(verificationRecordPath(f.layout)));
    assert.throws(() => publish("r1", f.layout, { store: f.store, verifier: { verify() {} } }), fails("evidence_missing"));
    assert.equal(f.store.get("r1")?.status, "refused");
    assert.equal(f.store.get("r1")?.boundDigest?.length, 64);
  } finally { f.close(); }
});

test("bound export rejects missing supplemental evidence and failed verification", () => {
  const f = fixture();
  try {
    bindProfile("r1", profile, f.layout, f.store);
    publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() });
    const file = verificationRecordPath(f.layout);
    const record = JSON.parse(readFileSync(file, "utf8"));
    delete record.supplementalChecks;
    writeFileSync(file, JSON.stringify(record));
    assert.throws(() => exportEvidence("r1", f.layout, { store: f.store }, path.join(f.root, "archive")), fails("evidence_binding_invalid"));
    record.supplementalChecks = ["supplemental"];
    record.status = "failed";
    writeFileSync(file, JSON.stringify(record));
    assert.throws(() => exportEvidence("r1", f.layout, { store: f.store }, path.join(f.root, "archive")), fails("verify_failed"));
  } finally { f.close(); }
});

test("forged empty success and failed bound verification are refused", () => {
  const f = fixture();
  try {
    const emptySuccess: Verifier = { verify(request) {
      mkdirSync(request.evidenceDir, { recursive: true });
      writeFileSync(verificationRecordPath(f.layout), JSON.stringify({ status: "passed", checks: [] }));
    } };
    assert.throws(() => publish("r1", f.layout, { store: f.store, verifier: emptySuccess }), fails("no_checks"));
    bindProfile("r1", profile, f.layout, f.store);
    const failedProfile = Buffer.from(JSON.stringify({ schemaVersion: 1, name: "ci", checks: [{ name: "bad", command: "exit 1", required: true }] }));
    bindProfile("r1", failedProfile, f.layout, f.store);
    assert.throws(() => publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() }), fails("verify_failed"));
    assert.equal(f.store.get("r1")?.status, "refused");
  } finally { f.close(); }
});

test("oversized verification record cannot be exported", () => {
  const f = fixture();
  try {
    bindProfile("r1", profile, f.layout, f.store);
    publish("r1", f.layout, { store: f.store, verifier: new ProcessVerifier() });
    writeFileSync(verificationRecordPath(f.layout), " ".repeat(256 * 1024 + 1));
    assert.throws(() => exportEvidence("r1", f.layout, { store: f.store }, path.join(f.root, "archive")), fails("evidence_invalid"));
  } finally { f.close(); }
});
