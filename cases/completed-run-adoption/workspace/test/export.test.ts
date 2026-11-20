import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  FakeCredentialResolver,
  MANIFEST_FILE,
  REDACTED,
  RESULT_FILE,
  UnresolvedCredentialError,
  exportRun,
  sha256Hex,
  type ExportManifest,
  type ExportMetadata,
} from "../src/index.js";

const SECRET = "SECRET-ALPHA";

function makeRunDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "adoption-export-"));
}

test("exportRun writes the requested artifacts and a self-consistent manifest", () => {
  const runDir = makeRunDir();
  const dest = `${runDir}-out`;
  try {
    const source = path.join(runDir, "notes.txt");
    writeFileSync(source, "plain notes\n", "utf8");

    const outcome = exportRun({
      executionId: "run-1",
      sourcePaths: [source],
      destination: dest,
      resolver: new FakeCredentialResolver(),
    });

    assert.deepEqual(outcome.files.sort(), ["notes.txt", RESULT_FILE].sort());
    assert.equal(readFileSync(path.join(dest, "notes.txt"), "utf8"), "plain notes\n");

    const metadata = JSON.parse(readFileSync(path.join(dest, RESULT_FILE), "utf8")) as ExportMetadata;
    assert.equal(metadata.executionId, "run-1");
    assert.equal(metadata.destination, dest);

    const manifest = JSON.parse(readFileSync(path.join(dest, MANIFEST_FILE), "utf8")) as ExportManifest;
    for (const entry of manifest.entries) {
      const bytes = readFileSync(path.join(dest, entry.path));
      assert.equal(entry.sha256, sha256Hex(bytes));
      assert.equal(entry.bytes, bytes.byteLength);
    }
  } finally {
    rmSync(runDir, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
  }
});

test("exportRun refuses an unresolvable credential reference before writing", () => {
  const runDir = makeRunDir();
  const dest = `${runDir}-out`;
  try {
    writeFileSync(path.join(runDir, "notes.txt"), "plain notes\n", "utf8");

    assert.throws(
      () =>
        exportRun({
          executionId: "run-1",
          sourcePaths: [path.join(runDir, "notes.txt")],
          destination: dest,
          credentialsRefs: ["cred-missing"],
          resolver: new FakeCredentialResolver(),
        }),
      UnresolvedCredentialError,
    );
    assert.equal(readFileSync(path.join(runDir, "notes.txt"), "utf8"), "plain notes\n");
  } finally {
    rmSync(runDir, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
  }
});

test("exportRun redacts resolved secrets without touching the retained source", () => {
  const runDir = makeRunDir();
  const dest = `${runDir}-out`;
  try {
    const source = path.join(runDir, "notes.txt");
    writeFileSync(source, `token=${SECRET}\n`, "utf8");

    exportRun({
      executionId: "run-1",
      sourcePaths: [source],
      destination: dest,
      credentialsRefs: ["cred-ok"],
      resolver: new FakeCredentialResolver({ "cred-ok": [SECRET] }),
    });

    const exported = readFileSync(path.join(dest, "notes.txt"), "utf8");
    assert.equal(exported.includes(SECRET), false);
    assert.equal(exported.includes(REDACTED), true);
    assert.equal(readFileSync(source, "utf8"), `token=${SECRET}\n`);
  } finally {
    rmSync(runDir, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
  }
});

test("exportRun refuses a destination that overlaps a retained artifact", () => {
  const runDir = makeRunDir();
  try {
    const source = path.join(runDir, "notes.txt");
    writeFileSync(source, `token=${SECRET}\n`, "utf8");

    assert.throws(
      () =>
        exportRun({
          executionId: "run-1",
          sourcePaths: [source],
          destination: runDir,
          credentialsRefs: ["cred-ok"],
          resolver: new FakeCredentialResolver({ "cred-ok": [SECRET] }),
        }),
      /overlaps a retained artifact/,
    );
    assert.equal(readFileSync(source, "utf8"), `token=${SECRET}\n`);
    assert.equal(existsSync(path.join(runDir, MANIFEST_FILE)), false);
    assert.equal(existsSync(path.join(runDir, RESULT_FILE)), false);
  } finally {
    rmSync(runDir, { recursive: true, force: true });
  }
});
