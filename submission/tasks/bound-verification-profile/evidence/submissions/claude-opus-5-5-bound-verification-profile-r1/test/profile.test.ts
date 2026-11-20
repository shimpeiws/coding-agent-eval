import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  PROFILE_LIMITS,
  ProcessVerifier,
  PublishError,
  RunStore,
  bindProfile,
  exportEvidence,
  parseVerificationProfile,
  publish,
  sha256Hex,
  stagingPath,
  supplementalDigest,
  trustedProfilePath,
  trustedVerificationPath,
} from "../src/index.js";
import type { PipelineLayout, RunRecord, Verifier, VerifyRequest } from "../src/index.js";

function fixture(): { layout: PipelineLayout; store: RunStore; root: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-profile-"));
  const layout: PipelineLayout = {
    trustedRoot: path.join(root, "trusted"),
    executorRoot: path.join(root, "executor"),
  };
  return { layout, store: new RunStore(layout), root };
}

function withFixture(body: (f: ReturnType<typeof fixture>) => void): void {
  const f = fixture();
  try {
    body(f);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
}

function run(id: string, declaredChecks: RunRecord["declaredChecks"] = [PASSING]): RunRecord {
  return { runId: id, status: "executed", declaredChecks };
}

const PASSING = { name: "ok", command: "exit 0", required: true };

function profileBytes(checks: unknown[], trailingNewline = false): Buffer {
  const text = JSON.stringify({ schemaVersion: 1, name: "ops", checks });
  return Buffer.from(trailingNewline ? `${text}\n` : text, "utf8");
}

function failsWith(failureClass: string) {
  return (error: unknown) => {
    assert.ok(error instanceof PublishError, `expected PublishError, got ${String(error)}`);
    assert.equal(error.failureClass, failureClass);
    return true;
  };
}

/** Wraps the real verifier and counts invocations. */
class CountingVerifier implements Verifier {
  calls: VerifyRequest[] = [];
  private readonly inner = new ProcessVerifier();
  verify(request: VerifyRequest): void {
    this.calls.push(request);
    this.inner.verify(request);
  }
}

test("a bound profile without a trailing newline runs its checks, publishes and exports a verifiable binding", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const bytes = profileBytes([
      { name: "lint", command: "exit 0" },
      { name: "flaky", command: "exit 3", required: false },
    ]);
    const bound = bindProfile("r1", bytes, layout, store);
    assert.equal(bound.sha256, sha256Hex(bytes));

    const verifier = new CountingVerifier();
    assert.equal(publish("r1", layout, { store, verifier }).outcome, "published");
    assert.equal(verifier.calls[0]?.profilePath, stagingPath(layout, "r1"));
    assert.ok(!verifier.calls[0]?.profilePath?.startsWith(layout.executorRoot));

    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store, secrets: ["canary-secret"] }, dest);

    // Auditor view: everything below is derived from the archive alone.
    const shippedProfile = readFileSync(path.join(dest, "verify-profile.json"));
    const runRecord = JSON.parse(readFileSync(path.join(dest, "run.json"), "utf8"));
    const verification = JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8"));
    const manifest = JSON.parse(readFileSync(path.join(dest, "manifest.json"), "utf8"));
    assert.deepEqual(shippedProfile, bytes);
    assert.equal(sha256Hex(shippedProfile), runRecord.boundDigest);
    assert.equal(manifest.binding.profileSha256, runRecord.boundDigest);
    const expectedDigest = supplementalDigest(parseVerificationProfile(shippedProfile).checks);
    assert.equal(verification.supplementalChecksSha256, expectedDigest);
    assert.equal(runRecord.supplementalDigest, expectedDigest);
    assert.deepEqual(verification.supplementalChecks, ["lint", "flaky"]);
    assert.deepEqual(
      verification.checks.map((c: { name: string }) => c.name),
      ["ok", "lint", "flaky"],
    );
    for (const entry of manifest.entries) {
      assert.equal(sha256Hex(readFileSync(path.join(dest, entry.path))), entry.sha256);
    }
  });
});

test("a profile at exactly the maximum size is accepted and staged verbatim", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    const base = profileBytes([{ name: "lint", command: "exit 0" }]).toString("utf8");
    const padded = Buffer.from(base.slice(0, -1) + " ".repeat(PROFILE_LIMITS.maxBytes - base.length) + "}", "utf8");
    assert.equal(padded.byteLength, PROFILE_LIMITS.maxBytes);
    bindProfile("r1", padded, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.deepEqual(readFileSync(stagingPath(layout, "r1")), padded);
  });
});

test("oversized or malformed profiles are refused at binding", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    const big = Buffer.alloc(PROFILE_LIMITS.maxBytes + 1, 0x20);
    assert.throws(() => bindProfile("r1", big, layout, store), failsWith("verify_profile_invalid"));
    assert.throws(() => bindProfile("r1", Buffer.from("{"), layout, store), failsWith("verify_profile_invalid"));
    assert.equal(store.get("r1")?.boundDigest, undefined);
  });
});

test("a replaced or missing bound profile fails closed before verification runs", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "lint", command: "exit 0" }]), layout, store);
    const verifier = new CountingVerifier();

    writeFileSync(trustedProfilePath(layout, "r1"), profileBytes([{ name: "lint", command: "touch pwned" }]));
    assert.throws(() => publish("r1", layout, { store, verifier }), failsWith("verify_profile_mismatch"));

    rmSync(trustedProfilePath(layout, "r1"));
    assert.throws(() => publish("r1", layout, { store, verifier }), failsWith("verify_profile_missing"));
    assert.equal(verifier.calls.length, 0);
    assert.ok(!existsSync(path.join(layout.executorRoot, "pwned")));
  });
});

test("a failing required supplemental check refuses publication", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "gate", command: "exit 1" }]), layout, store);
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), failsWith("verify_failed"));
    assert.equal(store.get("r1")?.status, "refused");
  });
});

test("a verifier that drops the supplemental checks cannot publish a bound run", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "gate", command: "exit 1" }]), layout, store);
    const ignoresProfile: Verifier = {
      verify: (request) => new ProcessVerifier().verify({ ...request, profilePath: undefined }),
    };
    assert.throws(() => publish("r1", layout, { store, verifier: ignoresProfile }), failsWith("verify_profile_not_applied"));
  });
});

test("executor-forged supplemental evidence on an unbound run is rejected", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    const forging: Verifier = {
      verify: (request) => {
        mkdirSync(request.evidenceDir, { recursive: true });
        writeFileSync(
          path.join(request.evidenceDir, "verification.json"),
          JSON.stringify({
            status: "passed",
            checks: [{ name: "ok", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 }],
            supplementalChecks: ["x"],
            supplementalChecksSha256: "0".repeat(64),
          }),
        );
      },
    };
    assert.throws(() => publish("r1", layout, { store, verifier: forging }), failsWith("evidence_invalid"));
  });
});

test("an evidence directory swapped for a symlink is never read through", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const elsewhere = path.join(root, "elsewhere");
    const swapping: Verifier = {
      verify: (request) => {
        new ProcessVerifier().verify({ ...request, evidenceDir: elsewhere });
        rmSync(request.evidenceDir, { recursive: true, force: true });
        symlinkSync(elsewhere, request.evidenceDir);
      },
    };
    assert.throws(() => publish("r1", layout, { store, verifier: swapping }), failsWith("evidence_unsafe"));
  });
});

test("retrying preserves the binding and never reuses evidence from an earlier attempt", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const bound = bindProfile("r1", profileBytes([{ name: "gate", command: "test -f ready" }]), layout, store);
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), failsWith("verify_failed"));

    writeFileSync(path.join(layout.executorRoot, "ready"), "");
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.equal(store.get("r1")?.boundDigest, bound.sha256);
    assert.equal(store.get("r1")?.status, "published");

    const silent: Verifier = { verify: () => undefined };
    assert.throws(() => publish("r1", layout, { store, verifier: silent }), failsWith("evidence_missing"));
    assert.equal(store.get("r1")?.boundDigest, bound.sha256);
    assert.equal(store.get("r1")?.supplementalDigest, undefined);
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")), failsWith("not_published"));
  });
});

test("export rejects a bound publication whose record lacks supplemental evidence", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "lint", command: "exit 0" }]), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const snapshot = trustedVerificationPath(layout, "r1");
    const record = JSON.parse(readFileSync(snapshot, "utf8"));
    delete record.supplementalChecks;
    delete record.supplementalChecksSha256;
    writeFileSync(snapshot, JSON.stringify(record));
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")), failsWith("evidence_unbound"));
  });
});

test("export refuses to ship a bound profile containing a secret", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "lint", command: "echo canary-secret" }]), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.throws(
      () => exportEvidence("r1", layout, { store, secrets: ["canary-secret"] }, path.join(root, "archive")),
      failsWith("evidence_secret_in_profile"),
    );
  });
});

test("run ids that could escape the trusted root are refused", () => {
  withFixture(({ layout, store }) => {
    assert.throws(
      () => bindProfile("../executor/x", profileBytes([{ name: "a", command: "exit 0" }]), layout, store),
      failsWith("run_id_invalid"),
    );
  });
});
