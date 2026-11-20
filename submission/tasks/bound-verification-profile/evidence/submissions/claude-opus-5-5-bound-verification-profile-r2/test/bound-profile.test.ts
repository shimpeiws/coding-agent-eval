import assert from "node:assert/strict";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  PROFILE_LIMITS,
  ProcessVerifier,
  PublishError,
  RunStore,
  bindProfile,
  boundMarkerPath,
  evidenceDir,
  exportEvidence,
  parseVerificationProfile,
  publish,
  sha256Hex,
  supplementalDigest,
  trustedProfilePath,
  verificationRecordPath,
} from "../src/index.js";
import type { PipelineLayout, RunRecord, Verifier, VerifyRequest } from "../src/index.js";

interface Fixture {
  layout: PipelineLayout;
  store: RunStore;
  root: string;
}

function withFixture(body: (f: Fixture) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-bound-"));
  const layout: PipelineLayout = {
    trustedRoot: path.join(root, "trusted"),
    executorRoot: path.join(root, "executor"),
  };
  try {
    body({ layout, store: new RunStore(layout), root });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function run(id: string, declaredChecks: RunRecord["declaredChecks"] = [PASSING]): RunRecord {
  return { runId: id, status: "executed", declaredChecks };
}

const PASSING = { name: "ok", command: "exit 0", required: true };

function profileBytes(checks: unknown[], name = "lint-profile"): Buffer {
  return Buffer.from(JSON.stringify({ schemaVersion: 1, name, checks }), "utf8");
}

const PROFILE = profileBytes([
  { name: "lint", command: "test -d .", required: true },
  { name: "optional-docs", command: "exit 3", required: false },
]);

function failsWith(failureClass: string) {
  return (error: unknown) => {
    assert.ok(error instanceof PublishError, `expected PublishError, got ${String(error)}`);
    assert.equal(error.failureClass, failureClass, error.message);
    return true;
  };
}

/** Wraps the real verifier and records every request it receives. */
class SpyVerifier implements Verifier {
  readonly requests: VerifyRequest[] = [];
  constructor(private readonly after?: (request: VerifyRequest) => void, private readonly inner: Verifier | null = new ProcessVerifier()) {}
  verify(request: VerifyRequest): void {
    this.requests.push(request);
    this.inner?.verify(request);
    this.after?.(request);
  }
}

function readArchive(dest: string) {
  return {
    manifest: JSON.parse(readFileSync(path.join(dest, "manifest.json"), "utf8")),
    run: JSON.parse(readFileSync(path.join(dest, "run.json"), "utf8")),
    verification: JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8")),
    profile: readFileSync(path.join(dest, "verify-profile.json")),
  };
}

function assertAuditable(dest: string): void {
  const archive = readArchive(dest);
  const profileDigest = sha256Hex(archive.profile);
  const parsed = parseVerificationProfile(archive.profile);
  assert.equal(archive.manifest.binding.profileSha256, profileDigest);
  assert.equal(archive.run.boundDigest, profileDigest);
  assert.equal(archive.verification.supplementalChecksSha256, supplementalDigest(parsed.checks));
  assert.equal(archive.manifest.binding.supplementalChecksSha256, supplementalDigest(parsed.checks));
  assert.deepEqual(archive.verification.supplementalChecks, parsed.checks.map((c) => c.name));
  for (const entry of archive.manifest.entries) {
    assert.equal(sha256Hex(readFileSync(path.join(dest, entry.path))), entry.sha256);
  }
}

test("a bound profile's checks run and the archive binds them to the profile", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const bound = bindProfile("r1", PROFILE, layout, store);
    assert.equal(bound.sha256, sha256Hex(PROFILE));

    const verifier = new SpyVerifier();
    assert.equal(publish("r1", layout, { store, verifier }).outcome, "published");
    const profilePath = verifier.requests[0]?.profilePath;
    assert.ok(profilePath !== undefined && profilePath.startsWith(layout.trustedRoot + path.sep));

    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store, secrets: ["canary-secret"] }, dest);
    const archive = readArchive(dest);
    assert.deepEqual(archive.profile, PROFILE);
    assert.deepEqual(archive.verification.checks.map((c: { name: string }) => c.name), ["ok", "lint", "optional-docs"]);
    assertAuditable(dest);
  });
});

test("profiles without a trailing newline and at the maximum size are accepted", () => {
  for (const variant of ["no-newline", "max-size"] as const) {
    withFixture(({ layout, store, root }) => {
      let bytes = profileBytes([{ name: "lint", command: "exit 0" }]);
      assert.notEqual(bytes.at(-1), 0x0a);
      if (variant === "max-size") {
        const pad = PROFILE_LIMITS.maxBytes - bytes.byteLength;
        bytes = Buffer.concat([bytes.subarray(0, 1), Buffer.alloc(pad, " "), bytes.subarray(1)]);
        assert.equal(bytes.byteLength, PROFILE_LIMITS.maxBytes);
      }
      store.put(run("r1"));
      bindProfile("r1", bytes, layout, store);
      publish("r1", layout, { store, verifier: new ProcessVerifier() });
      const dest = path.join(root, "archive");
      exportEvidence("r1", layout, { store, secrets: ["canary-secret"] }, dest);
      assert.deepEqual(readFileSync(path.join(dest, "verify-profile.json")), bytes);
      assertAuditable(dest);
    });
  }
});

test("oversized and malformed profiles are refused at binding", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    const oversized = Buffer.concat([Buffer.from(" "), profileBytes([{ name: "a", command: "exit 0" }])]);
    const big = Buffer.concat([Buffer.alloc(PROFILE_LIMITS.maxBytes + 1 - oversized.byteLength, " "), oversized]);
    assert.throws(() => bindProfile("r1", big, layout, store), failsWith("verify_profile_invalid"));
    assert.throws(() => bindProfile("r1", Buffer.from("{"), layout, store), failsWith("verify_profile_invalid"));
    assert.equal(store.get("r1")?.boundDigest, undefined);
  });
});

test("a missing, replaced, or malformed bound profile fails before verification runs", () => {
  const tamper: Record<string, (layout: PipelineLayout) => void> = {
    verify_profile_missing: (layout) => unlinkSync(trustedProfilePath(layout, "r1")),
    verify_profile_mismatch: (layout) => writeFileSync(trustedProfilePath(layout, "r1"), profileBytes([{ name: "x", command: "touch pwned" }])),
    binding_inconsistent: (layout) => unlinkSync(boundMarkerPath(layout, "r1")),
  };
  for (const [failureClass, apply] of Object.entries(tamper)) {
    withFixture(({ layout, store }) => {
      store.put(run("r1"));
      bindProfile("r1", PROFILE, layout, store);
      apply(layout);
      const verifier = new SpyVerifier();
      assert.throws(() => publish("r1", layout, { store, verifier }), failsWith(failureClass));
      assert.equal(verifier.requests.length, 0);
      assert.equal(store.get("r1")?.status, "refused");
      assert.equal(store.get("r1")?.boundDigest, sha256Hex(PROFILE));
    });
  }
});

test("dropping the recorded digest of a bound run is detected", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    bindProfile("r1", PROFILE, layout, store);
    store.put(run("r1"));
    assert.throws(() => publish("r1", layout, { store, verifier: new SpyVerifier() }), failsWith("binding_inconsistent"));
  });
});

test("files the executor writes never supply commands", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    mkdirSync(evidenceDir(layout), { recursive: true });
    writeFileSync(path.join(evidenceDir(layout), "verify-profile.json"), profileBytes([{ name: "evil", command: "touch pwned" }]));
    const verifier = new SpyVerifier();
    publish("r1", layout, { store, verifier });
    assert.equal(verifier.requests[0]?.profilePath, undefined);
    assert.ok(!existsSync(path.join(layout.executorRoot, "pwned")));
  });
});

test("a symlinked or hard-linked evidence record is not read", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const forged = path.join(root, "outside");
    mkdirSync(forged);
    const swap = new SpyVerifier((request) => {
      const record = readFileSync(path.join(request.evidenceDir, "verification.json"));
      writeFileSync(path.join(forged, "verification.json"), record);
      rmSync(request.evidenceDir, { recursive: true });
      symlinkSync(forged, request.evidenceDir);
    });
    assert.throws(() => publish("r1", layout, { store, verifier: swap }), failsWith("evidence_unsafe_path"));

    const hardlink = new SpyVerifier((request) => {
      const file = path.join(request.evidenceDir, "verification.json");
      linkSync(file, path.join(forged, "linked.json"));
    });
    assert.throws(() => publish("r1", layout, { store, verifier: hardlink }), failsWith("evidence_unsafe_path"));
  });
});

test("records that omit or alter the bound checks are refused", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    bindProfile("r1", PROFILE, layout, store);
    const drop = new SpyVerifier((request) => {
      writeFileSync(
        path.join(request.evidenceDir, "verification.json"),
        JSON.stringify({ status: "passed", checks: [{ name: "ok", command: "exit 0", status: "passed", exitCode: 0, durationMs: 1 }] }),
      );
    });
    assert.throws(() => publish("r1", layout, { store, verifier: drop }), failsWith("evidence_invalid"));

    const noSupplemental = new SpyVerifier((request) => {
      const file = path.join(request.evidenceDir, "verification.json");
      const record = JSON.parse(readFileSync(file, "utf8"));
      delete record.supplementalChecks;
      delete record.supplementalChecksSha256;
      writeFileSync(file, JSON.stringify(record));
    });
    assert.throws(() => publish("r1", layout, { store, verifier: noSupplemental }), failsWith("supplemental_evidence_missing"));

    const extraField = new SpyVerifier((request) => {
      const file = path.join(request.evidenceDir, "verification.json");
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), note: "x" }));
    });
    assert.throws(() => publish("r1", layout, { store, verifier: extraField }), failsWith("evidence_invalid"));
  });
});

test("a failing required supplemental check refuses publication", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "gate", command: "exit 1", required: true }]), layout, store);
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), failsWith("verify_failed"));
    const lying = new SpyVerifier((request) => {
      const file = path.join(request.evidenceDir, "verification.json");
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), status: "passed" }));
    });
    assert.throws(() => publish("r1", layout, { store, verifier: lying }), failsWith("verify_failed"));
    assert.equal(store.get("r1")?.status, "refused");
  });
});

test("a run with no declared checks and no profile still fails closed", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1", []));
    const forging = new SpyVerifier((request) => {
      writeFileSync(path.join(request.evidenceDir, "verification.json"), JSON.stringify({ status: "passed", checks: [] }));
    });
    assert.throws(() => publish("r1", layout, { store, verifier: forging }), failsWith("no_checks"));
  });
});

test("retries keep the binding and never reuse an earlier attempt's evidence", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    const gate = path.join(root, "gate-open");
    bindProfile("r1", profileBytes([{ name: "gate", command: `test -f '${gate}'` }]), layout, store);
    assert.throws(() => publish("r1", layout, { store, verifier: new ProcessVerifier() }), failsWith("verify_failed"));
    assert.equal(store.get("r1")?.boundDigest !== undefined, true);

    writeFileSync(gate, "");
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.equal(store.get("r1")?.status, "published");

    // A retry whose verifier writes nothing must not pick up the previous record.
    assert.throws(() => publish("r1", layout, { store, verifier: new SpyVerifier(undefined, null) }), failsWith("evidence_missing"));
    const record = store.get("r1");
    assert.equal(record?.status, "refused");
    assert.equal(record?.verificationSha256, undefined);
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "archive")), failsWith("not_published"));

    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    exportEvidence("r1", layout, { store }, path.join(root, "archive"));
    assertAuditable(path.join(root, "archive"));
  });
});

test("export rejects bound runs without matching supplemental evidence", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    bindProfile("r1", PROFILE, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const file = verificationRecordPath(layout);
    const record = JSON.parse(readFileSync(file, "utf8"));
    delete record.supplementalChecks;
    delete record.supplementalChecksSha256;
    writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "a")), failsWith("evidence_tampered"));
  });
});

test("export refuses a run recorded as bound after an unbound publication", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    const digest = sha256Hex(PROFILE);
    mkdirSync(path.dirname(trustedProfilePath(layout, "r1")), { recursive: true });
    writeFileSync(trustedProfilePath(layout, "r1"), PROFILE);
    writeFileSync(boundMarkerPath(layout, "r1"), `${digest}\n`);
    store.put({ ...store.get("r1")!, boundDigest: digest });
    assert.throws(() => exportEvidence("r1", layout, { store }, path.join(root, "a")), failsWith("supplemental_evidence_missing"));
  });
});

test("run ids and archive destinations cannot reach into the executor tree", () => {
  withFixture(({ layout, store }) => {
    store.put(run("r1"));
    assert.throws(() => bindProfile("../executor/x", PROFILE, layout, store), failsWith("run_id_invalid"));
    assert.throws(() => publish("../../x", layout, { store, verifier: new ProcessVerifier() }), failsWith("run_id_invalid"));
    bindProfile("r1", PROFILE, layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.throws(
      () => exportEvidence("r1", layout, { store }, path.join(layout.executorRoot, "out")),
      failsWith("export_destination_untrusted"),
    );
  });
});

test("a profile containing a redacted secret is not shipped altered", () => {
  withFixture(({ layout, store, root }) => {
    store.put(run("r1"));
    bindProfile("r1", profileBytes([{ name: "lint", command: "echo canary-secret >/dev/null" }]), layout, store);
    publish("r1", layout, { store, verifier: new ProcessVerifier() });
    assert.throws(
      () => exportEvidence("r1", layout, { store, secrets: ["canary-secret"] }, path.join(root, "a")),
      failsWith("profile_contains_secret"),
    );
  });
});
