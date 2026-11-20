import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  evidenceDir,
  exportEvidence,
  publish,
  stagingPath,
  supplementalDigest,
  trustedProfilePath,
  verificationSnapshotPath,
} from "../src/index.js";
import type { PipelineLayout, RunRecord, Verifier, VerifyRequest } from "../src/index.js";

function fixture(): { layout: PipelineLayout; store: RunStore; root: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-bind-"));
  const layout: PipelineLayout = {
    trustedRoot: path.join(root, "trusted"),
    executorRoot: path.join(root, "executor"),
  };
  mkdirSync(layout.executorRoot, { recursive: true });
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

function run(id: string, declaredChecks: RunRecord["declaredChecks"] = []): RunRecord {
  return { runId: id, status: "executed", declaredChecks };
}

const PASSING = { name: "ok", command: "exit 0", required: true };
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

function profileBytes(checks: unknown[], trailingNewline = true): Buffer {
  const text = JSON.stringify({ schemaVersion: 1, name: "p", checks });
  return Buffer.from(trailingNewline ? `${text}\n` : text, "utf8");
}

/** A profile of exactly PROFILE_LIMITS.maxBytes with no trailing newline. */
function maxSizeProfile(): Buffer {
  const skeleton = JSON.stringify({ schemaVersion: 1, name: "p", checks: [{ name: "pad", command: "exit 0" }], pad: "" });
  const pad = "x".repeat(PROFILE_LIMITS.maxBytes - Buffer.byteLength(skeleton));
  const bytes = Buffer.from(skeleton.replace('"pad":""', `"pad":"${pad}"`), "utf8");
  assert.equal(bytes.byteLength, PROFILE_LIMITS.maxBytes);
  return bytes;
}

function isClass(failureClass: string) {
  return (error: unknown) => error instanceof PublishError && error.failureClass === failureClass;
}

class RecordingVerifier implements Verifier {
  calls = 0;
  readonly inner = new ProcessVerifier();
  verify(request: VerifyRequest): void {
    this.calls += 1;
    this.inner.verify(request);
  }
}

test("a bound profile runs its checks, publishes, and exports bound evidence", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1", [PASSING]));
    const bytes = profileBytes([
      { name: "lint", command: "exit 0" },
      { name: "optional", command: "exit 3", required: false },
    ]);
    const bound = bindProfile("r1", bytes, layout, store);
    assert.equal(bound.sha256, sha(bytes));

    assert.equal(publish("r1", layout, { store, verifier: new ProcessVerifier() }).outcome, "published");
    const stored = store.get("r1");
    assert.equal(stored?.status, "published");
    assert.equal(stored?.boundDigest, sha(bytes));

    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store }, dest);
    const verification = JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8"));
    assert.deepEqual(verification.supplementalChecks, ["lint", "optional"]);
    assert.deepEqual(
      verification.checks.map((c: { name: string }) => c.name),
      ["ok", "lint", "optional"],
    );
    const shipped = readFileSync(path.join(dest, "verify-profile.json"));
    assert.ok(shipped.equals(bytes));
    const manifest = JSON.parse(readFileSync(path.join(dest, "manifest.json"), "utf8"));
    assert.equal(manifest.binding.profileSha256, sha(shipped));
    assert.equal(manifest.binding.supplementalChecksSha256, verification.supplementalChecksSha256);
    const runRecord = JSON.parse(readFileSync(path.join(dest, "run.json"), "utf8"));
    assert.equal(runRecord.boundDigest, sha(shipped));
    for (const entry of manifest.entries) {
      assert.equal(sha(readFileSync(path.join(dest, entry.path))), entry.sha256);
    }
  });
});

test("max-size profiles without a trailing newline round-trip byte-exact, even with secrets", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const bytes = maxSizeProfile();
    bindProfile("r1", bytes, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier(), secrets: ["CANARY"] });
    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store, secrets: ["CANARY"] }, dest);
    assert.ok(readFileSync(path.join(dest, "verify-profile.json")).equals(bytes));
  });
});

test("oversize or malformed profiles are refused at binding", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    const big = Buffer.concat([maxSizeProfile(), Buffer.from("\n")]);
    assert.throws(() => bindProfile("r1", big, layout, store), isClass("verify_profile_invalid"));
    assert.throws(() => bindProfile("r1", Buffer.from("{"), layout, store), isClass("verify_profile_invalid"));
    assert.throws(() => bindProfile("nope", profileBytes([PASSING]), layout, store), isClass("run_unknown"));
    assert.equal(store.get("r1")?.boundDigest, undefined);
  });
});

test("a replaced, malformed, or missing retained profile fails closed before verification", () => {
  for (const [mutate, failureClass] of [
    [(file: string) => writeFileSync(file, profileBytes([{ name: "evil", command: "exit 0" }])), "verify_profile_mismatch"],
    [(file: string) => writeFileSync(file, "not json"), "verify_profile_mismatch"],
    [(file: string) => rmSync(file), "verify_profile_missing"],
  ] as const) {
    withFixture(({ layout, store }) => {
      store.put(run("r1", [PASSING]));
      bindProfile("r1", profileBytes([{ name: "lint", command: "exit 0" }]), layout, store);
      mutate(trustedProfilePath(layout, "r1"));
      const verifier = new RecordingVerifier();
      assert.throws(() => publish("r1", layout, { store, verifier }), isClass(failureClass));
      assert.equal(verifier.calls, 0);
      assert.equal(store.get("r1")?.status, "refused");
    });
  }
});

test("dropping the recorded binding cannot downgrade a bound run", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1", [PASSING]));
    bindProfile("r1", profileBytes([{ name: "lint", command: "exit 1" }]), layout, store);
    store.put(run("r1", [PASSING]));
    const verifier = new RecordingVerifier();
    assert.throws(() => publish("r1", layout, { store, verifier }), isClass("verify_profile_binding_lost"));
    assert.equal(verifier.calls, 0);
  });
});

test("executor-written files never supply checks or evidence", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1", [PASSING]));
    // Executor plants a profile, a forged record, and a symlink into trusted state.
    mkdirSync(evidenceDir(layout), { recursive: true });
    writeFileSync(path.join(layout.executorRoot, "verify-profile.json"), profileBytes([{ name: "x", command: "touch pwned" }]));
    writeFileSync(path.join(evidenceDir(layout), "verify-profile.json"), profileBytes([{ name: "x", command: "touch pwned" }]));
    const seen: VerifyRequest[] = [];
    publish("r1", layout, {
      store,
      verifier: { verify: (request) => (seen.push(request), new ProcessVerifier().verify(request)) },
    });
    assert.equal(seen[0]?.profilePath, undefined);
    assert.ok(!seen[0]?.evidenceDir.startsWith(layout.executorRoot));
    assert.ok(!existsSync(path.join(layout.executorRoot, "pwned")));

    // Replacing the executor evidence dir with a symlink after publication is irrelevant to export.
    rmSync(evidenceDir(layout), { recursive: true });
    symlinkSync(path.join(layout.trustedRoot, "runs", "r1"), evidenceDir(layout));
    exportEvidence("r1", layout, { store }, path.join(root, "archive"));
    assert.ok(existsSync(verificationSnapshotPath(layout, "r1")));

    // Bound run: the profile path handed to the verifier is under the trusted root.
    store.put(run("r2", [PASSING]));
    bindProfile("r2", profileBytes([{ name: "lint", command: "exit 0" }]), layout, store);
    seen.length = 0;
    publish("r2", layout, {
      store,
      verifier: { verify: (request) => (seen.push(request), new ProcessVerifier().verify(request)) },
    });
    assert.equal(seen[0]?.profilePath, stagingPath(layout, "r2"));
  });
});

test("a verifier that ignores the profile is rejected", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1", [PASSING]));
    bindProfile("r1", profileBytes([{ name: "lint", command: "exit 0" }]), layout, store);
    const verifier: Verifier = {
      verify: ({ declaredChecks, evidenceDir: dir, workDir }) =>
        new ProcessVerifier().verify({ declaredChecks, evidenceDir: dir, workDir }),
    };
    assert.throws(() => publish("r1", layout, { store, verifier }), isClass("evidence_unbound"));
  });
});

test("a bound record stripped of supplemental evidence is rejected at export", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1", [PASSING]));
    bindProfile("r1", profileBytes([{ name: "lint", command: "exit 0" }]), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const snapshot = verificationSnapshotPath(layout, "r1");
    const record = JSON.parse(readFileSync(snapshot, "utf8"));
    delete record.supplementalChecks;
    delete record.supplementalChecksSha256;
    const bytes = JSON.stringify(record);
    writeFileSync(snapshot, bytes);
    store.put({ ...store.get("r1")!, verificationSha256: sha(bytes) });
    assert.throws(
      () => exportEvidence("r1", layout, { store }, path.join(root, "archive")),
      isClass("evidence_unbound"),
    );
  });
});

test("forged, oversize, or malformed verification records are refused", () => {
  const cases: [string, string][] = [
    [JSON.stringify({ status: "passed", checks: [] }), "no_checks"],
    [JSON.stringify({ status: "passed", checks: [{ name: "other", command: "x", status: "passed", exitCode: 0, durationMs: 1 }] }), "evidence_mismatch"],
    [JSON.stringify({ status: "passed", checks: "nope" }), "evidence_invalid"],
    ["x".repeat(2 * 1024 * 1024), "evidence_invalid"],
    [JSON.stringify({ status: "failed", checks: [{ name: "ok", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 }] }), "verify_failed"],
    [JSON.stringify({ status: "passed", checks: [{ name: "ok", command: "exit 0", status: "failed", exitCode: 1, durationMs: 1 }] }), "verify_failed"],
  ];
  for (const [content, failureClass] of cases) {
    withFixture(({ layout, store }) => {
      store.put(run("r1", [PASSING]));
      const verifier: Verifier = {
        verify: ({ evidenceDir: dir }) => {
          mkdirSync(dir, { recursive: true });
          writeFileSync(path.join(dir, "verification.json"), content);
        },
      };
      assert.throws(() => publish("r1", layout, { store, verifier }), isClass(failureClass));
    });
  }
});

test("a bound run with a failing required supplemental check is refused", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1", [PASSING]));
    bindProfile("r1", profileBytes([{ name: "lint", command: "exit 1" }]), layout, store);
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), isClass("verify_failed"));
    assert.throws(
      () => exportEvidence("r1", layout, { store }, path.join(root, "archive")),
      isClass("evidence_missing"),
    );
  });
});

test("retries keep the binding and never reuse earlier evidence", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1", [PASSING]));
    const bytes = profileBytes([{ name: "lint", command: "test -f ok-marker" }]);
    bindProfile("r1", bytes, layout, store);
    writeFileSync(path.join(layout.executorRoot, "ok-marker"), "");
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.equal(store.get("r1")?.status, "published");

    // Second attempt fails: the first attempt's evidence must not survive.
    rmSync(path.join(layout.executorRoot, "ok-marker"));
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), isClass("verify_failed"));
    assert.equal(store.get("r1")?.boundDigest, sha(bytes));
    assert.ok(!existsSync(verificationSnapshotPath(layout, "r1")));
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "a1")), isClass("evidence_missing"));

    // A verifier that writes nothing cannot inherit evidence from an earlier attempt.
    assert.throws(() => publish("r1", layout, { store, verifier: { verify: () => {} } }), isClass("evidence_missing"));

    writeFileSync(path.join(layout.executorRoot, "ok-marker"), "");
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const record = store.get("r1");
    assert.equal(record?.boundDigest, sha(bytes));
    assert.equal(record?.supplementalDigest, supplementalDigest([{ name: "lint", command: "test -f ok-marker", required: true }]));
    exportEvidence("r1", layout, { store }, path.join(root, "a2"));
  });
});
