import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { diffTrees, manifestOfDir, reconstructSubmission, type BaselineManifest, type ChangesManifest } from "./reconstruct.js";

function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function git(dir: string, args: readonly string[]): void {
  execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
}

/** Creates a git seed repo with the given files and returns its HEAD. */
function makeSeed(dir: string, files: Record<string, Buffer>): string {
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git(dir, ["init", "-b", "main"]);
  git(dir, ["add", "-A"]);
  git(dir, ["-c", "user.name=test", "-c", "user.email=test@localhost", "commit", "-m", "seed", "--no-gpg-sign"]);
  return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

const BASELINE_DIGEST = `sha256:${"a".repeat(64)}`;
const OTHER_DIGEST = `sha256:${"b".repeat(64)}`;

function baselineOf(files: Record<string, Buffer>): BaselineManifest["files"] {
  const out: BaselineManifest["files"] = {};
  for (const [rel, content] of Object.entries(files)) {
    out[rel] = { digest: `sha256:${sha256Hex(content)}`, mode: 0o644, bytes: content.byteLength };
  }
  return out;
}

function writeRunDir(
  runDir: string,
  options: {
    baseline?: BaselineManifest["files"];
    baselineManifestOverrides?: Record<string, unknown>;
    changes?: ChangesManifest;
    retained?: Record<string, Buffer>;
  },
): void {
  mkdirSync(runDir, { recursive: true });
  if (options.baseline !== undefined) {
    writeFileSync(
      path.join(runDir, "baseline-manifest.json"),
      JSON.stringify({
        version: 1,
        materialized_digest: BASELINE_DIGEST,
        files: options.baseline,
        head: "unused",
        ...(options.baselineManifestOverrides ?? {}),
      }),
    );
  }
  if (options.changes !== undefined) {
    writeFileSync(path.join(runDir, "changes.json"), JSON.stringify(options.changes));
  }
  for (const [rel, content] of Object.entries(options.retained ?? {})) {
    const target = path.join(runDir, "workspace", rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

function readTree(dir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const rel of manifestOfDir(dir).keys()) {
    out.set(rel, readFileSync(path.join(dir, rel)));
  }
  return out;
}

test("in-cell install/build residue is dropped from the reconstructed submission (#38)", () => {
  // A case workspace ships no .gitignore, so `npm ci` inside the cell leaves
  // node_modules/dist residue that yuurei records as added/unrecorded
  // durable files. Reconstruction applies the same filter the seed does —
  // residue never freezes into the graded tree.
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const baseline = { "src.ts": Buffer.from("src\n") };
    const head = makeSeed(path.join(dir, "seed"), baseline);

    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf(baseline),
      changes: {
        version: 1,
        baseline_digest: BASELINE_DIGEST,
        added: ["answer.txt", "node_modules/dep/index.js", "dist/out.js", ".env"],
        modified: [],
        deleted: [],
      },
      retained: {
        "answer.txt": Buffer.from("answer\n"),
        "node_modules/dep/index.js": Buffer.from("module\n"),
        "dist/out.js": Buffer.from("built\n"),
        ".env": Buffer.from("SECRET=1\n"),
        "coverage/lcov.info": Buffer.from("cov\n"), // residue that changes.json never recorded
      },
    });

    const out = path.join(dir, "submission");
    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: out });
    assert.equal(result.status, "reconstructed", result.status === "incomplete" ? result.reason : "");
    assert.deepEqual([...readTree(out).keys()].sort(), ["answer.txt", "src.ts"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reconstructs add/modify/delete, empty, and binary files byte-exactly", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const baseline = {
      "keep.ts": Buffer.from("keep\n"),
      "modify.ts": Buffer.from("old\n"),
      "delete.md": Buffer.from("gone\n"),
      "raw.bin": Buffer.from([0x00, 0x01, 0xff]),
    };
    const head = makeSeed(path.join(dir, "seed"), baseline);

    const retained = {
      "modify.ts": Buffer.from("new\n"),
      "added.txt": Buffer.from("added\n"),
      "empty.txt": Buffer.alloc(0),
      "blob.bin": Buffer.from([0xde, 0xad, 0x00, 0xbe]),
    };
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf(baseline),
      changes: {
        version: 1,
        baseline_digest: BASELINE_DIGEST,
        added: ["added.txt", "empty.txt", "blob.bin"],
        modified: ["modify.ts"],
        deleted: ["delete.md"],
      },
      retained,
    });

    const out = path.join(dir, "submission");
    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: out });
    assert.equal(result.status, "reconstructed");

    const tree = readTree(out);
    assert.deepEqual([...tree.keys()].sort(), ["added.txt", "blob.bin", "empty.txt", "keep.ts", "modify.ts", "raw.bin"]);
    assert.equal(tree.get("keep.ts")?.toString(), "keep\n");
    assert.equal(tree.get("modify.ts")?.toString(), "new\n");
    assert.deepEqual(tree.get("raw.bin"), Buffer.from([0x00, 0x01, 0xff]));
    assert.deepEqual(tree.get("blob.bin"), Buffer.from([0xde, 0xad, 0x00, 0xbe]));
    assert.equal(tree.get("empty.txt")?.byteLength, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reconstructs a no-change run identically to the baseline", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const baseline = { "a.ts": Buffer.from("a\n"), "b/c.txt": Buffer.from("c\n") };
    const head = makeSeed(path.join(dir, "seed"), baseline);
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf(baseline),
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: [], deleted: [] },
      retained: {},
    });

    const out = path.join(dir, "submission");
    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: out });
    assert.equal(result.status, "reconstructed");
    const expected = path.join(dir, "expected");
    for (const [rel, content] of Object.entries(baseline)) {
      const target = path.join(expected, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    assert.equal(diffTrees(expected, out).length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when changes.json is absent", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, { baseline: baselineOf({ "a.ts": Buffer.from("a\n") }) });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when a changed file has no retained bytes", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf({ "a.ts": Buffer.from("a\n") }),
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: ["new.ts"], modified: [], deleted: [] },
      retained: {},
    });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "reports incomplete when a retained file cannot be read",
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
    try {
      const baseline = { "a.ts": Buffer.from("a\n") };
      const head = makeSeed(path.join(dir, "seed"), baseline);
      const runDir = path.join(dir, "run");
      writeRunDir(runDir, {
        baseline: baselineOf(baseline),
        changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: ["locked.ts"], modified: [], deleted: [] },
        retained: { "locked.ts": Buffer.from("locked\n") },
      });
      chmodSync(path.join(runDir, "workspace", "locked.ts"), 0o000);

      const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
      assert.equal(result.status, "incomplete");
      if (result.status === "incomplete") assert.match(result.reason, /locked\.ts could not be read/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("reports incomplete when the retained workspace cannot be listed", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const baseline = { "a.ts": Buffer.from("a\n") };
    const head = makeSeed(path.join(dir, "seed"), baseline);
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf(baseline),
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: ["new.ts"], modified: [], deleted: [] },
      retained: {},
    });
    // Replace the durable workspace directory with a regular file so the
    // listing fails with ENOTDIR instead of throwing out of reconstructSubmission.
    const workspace = path.join(runDir, "workspace");
    rmSync(workspace, { recursive: true, force: true });
    writeFileSync(workspace, "not a directory\n");

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
    if (result.status === "incomplete") assert.match(result.reason, /could not be listed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when baseline bytes no longer verify", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    // The manifest records a different digest than the seed's actual bytes.
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("actual\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: { "a.ts": { digest: `sha256:${sha256Hex(Buffer.from("expected\n"))}`, mode: 0o644, bytes: 9 } } as BaselineManifest["files"],
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: [], deleted: [] },
      retained: {},
    });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when changes.json is syntactically valid but malformed", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, { baseline: baselineOf({ "a.ts": Buffer.from("a\n") }) });
    // Valid JSON, wrong shape: the change set is a bare object, not the manifest.
    writeFileSync(path.join(runDir, "changes.json"), "{}");

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when changes.json anchors a different baseline", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf({ "a.ts": Buffer.from("a\n") }),
      changes: { version: 1, baseline_digest: OTHER_DIGEST, added: [], modified: [], deleted: [] },
      retained: {},
    });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
    if (result.status === "incomplete") assert.match(result.reason, /different baseline/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when the baseline manifest lacks materialized_digest", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf({ "a.ts": Buffer.from("a\n") }),
      baselineManifestOverrides: { materialized_digest: undefined },
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: [], deleted: [] },
      retained: {},
    });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when a modified path is absent from the baseline", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf({ "a.ts": Buffer.from("a\n") }),
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: ["ghost.ts"], deleted: [] },
      retained: { "ghost.ts": Buffer.from("ghost\n") },
    });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
    if (result.status === "incomplete") assert.match(result.reason, /not in the baseline/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("keeps the previous output tree when a later reconstruction is incomplete", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n"), "b.ts": Buffer.from("b\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf({ "a.ts": Buffer.from("a\n"), "b.ts": Buffer.from("b\n") }),
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: [], deleted: [] },
      retained: {},
    });
    const out = path.join(dir, "submission");
    const first = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: out });
    assert.equal(first.status, "reconstructed");

    // Corrupt the manifest's record for b.ts so the baseline loop fails
    // after a.ts has already been written into the staging tree.
    writeRunDir(runDir, {
      baseline: {
        "a.ts": { digest: `sha256:${sha256Hex(Buffer.from("a\n"))}`, mode: 0o644, bytes: 2 },
        "b.ts": { digest: `sha256:${sha256Hex(Buffer.from("corrupt\n"))}`, mode: 0o644, bytes: 8 },
      },
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: [], deleted: [] },
      retained: {},
    });
    const second = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: out });
    assert.equal(second.status, "incomplete");
    // `out` still holds the first reconstruction, not a partial second tree.
    assert.equal(readFileSync(path.join(out, "a.ts"), "utf8"), "a\n");
    assert.equal(readFileSync(path.join(out, "b.ts"), "utf8"), "b\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("takes changed and added file modes from the retained workspace", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const baseline = { "tool.sh": Buffer.from("#!/bin/sh\nold\n"), "keep.ts": Buffer.from("keep\n") };
    const head = makeSeed(path.join(dir, "seed"), baseline);
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf(baseline),
      changes: {
        version: 1,
        baseline_digest: BASELINE_DIGEST,
        added: ["run.sh"],
        modified: ["tool.sh"],
        deleted: [],
      },
      retained: { "tool.sh": Buffer.from("#!/bin/sh\nnew\n"), "run.sh": Buffer.from("#!/bin/sh\nrun\n") },
    });
    // The agent flipped the executable bits inside the cell.
    chmodSync(path.join(runDir, "workspace", "tool.sh"), 0o755);
    chmodSync(path.join(runDir, "workspace", "run.sh"), 0o755);

    const out = path.join(dir, "submission");
    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: out });
    assert.equal(result.status, "reconstructed");
    assert.equal(statSync(path.join(out, "tool.sh")).mode & 0o777, 0o755);
    assert.equal(statSync(path.join(out, "run.sh")).mode & 0o777, 0o755);
    assert.equal(statSync(path.join(out, "keep.ts")).mode & 0o777, 0o644);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diffTrees reports an executable-bit difference as mode", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const expected = path.join(dir, "expected");
    const actual = path.join(dir, "actual");
    mkdirSync(expected, { recursive: true });
    mkdirSync(actual, { recursive: true });
    writeFileSync(path.join(expected, "tool.sh"), "#!/bin/sh\nexit 0\n");
    writeFileSync(path.join(actual, "tool.sh"), "#!/bin/sh\nexit 0\n");
    chmodSync(path.join(expected, "tool.sh"), 0o755);

    const differences = diffTrees(expected, actual);
    assert.deepEqual(differences, [{ path: "tool.sh", kind: "mode" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports incomplete when durable workspace retains an unrecorded file", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-recon-"));
  try {
    const head = makeSeed(path.join(dir, "seed"), { "a.ts": Buffer.from("a\n") });
    const runDir = path.join(dir, "run");
    writeRunDir(runDir, {
      baseline: baselineOf({ "a.ts": Buffer.from("a\n") }),
      changes: { version: 1, baseline_digest: BASELINE_DIGEST, added: [], modified: [], deleted: [] },
      retained: { "stray.txt": Buffer.from("stray\n") },
    });

    const result = reconstructSubmission({ runDir, seedDir: path.join(dir, "seed"), baselineRef: head, outDir: path.join(dir, "out") });
    assert.equal(result.status, "incomplete");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
