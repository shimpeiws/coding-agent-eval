import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkRequiredRootFiles,
  checkSha256sums,
  sanitizeTree,
  sha256Digest,
  treeDigestExcept,
  writeJson,
  writeSha256sums,
} from "./submission-pack.js";
import { treeDigest } from "../../runner/lib/trial.js";

function fixture(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pack-test-"));
  mkdirSync(path.join(dir, "node_modules", "dep"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules", "dep", "index.js"), "x");
  mkdirSync(path.join(dir, "dist"), { recursive: true });
  writeFileSync(path.join(dir, "dist", "out.js"), "x");
  writeFileSync(path.join(dir, ".npmrc"), "cache=/Users/host/.npm\noffline=true\n");
  writeFileSync(path.join(dir, "run.log"), "raw log");
  writeFileSync(path.join(dir, ".env.local"), "SECRET=1");
  writeFileSync(path.join(dir, "src.ts"), "keep me");
  writeFileSync(path.join(dir, "package.json"), "{}");
  return dir;
}

test("sanitizeTree strips host-local and unshareable entries", () => {
  const dir = fixture();
  const result = sanitizeTree(dir);
  for (const gone of ["node_modules", "dist", ".npmrc", "run.log", ".env.local"]) {
    assert.ok(result.removed.includes(gone), `expected ${gone} removed`);
  }
  assert.ok(!result.removed.includes("src.ts"));
  assert.ok(!result.removed.includes("package.json"));
});

test("sanitizeTree keeps .env.example while stripping other env files", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pack-env-"));
  try {
    writeFileSync(path.join(dir, ".env"), "SECRET=1");
    writeFileSync(path.join(dir, ".env.local"), "SECRET=1");
    writeFileSync(path.join(dir, ".env.example"), "# no keys required\n");
    const result = sanitizeTree(dir);
    assert.ok(result.removed.includes(".env"));
    assert.ok(result.removed.includes(".env.local"));
    assert.ok(!result.removed.includes(".env.example"));
    assert.ok(existsSync(path.join(dir, ".env.example")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sanitizeTree removes a symlink named .env.example", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pack-env-link-"));
  try {
    writeFileSync(path.join(dir, "real.txt"), "x\n");
    symlinkSync(path.join(dir, "real.txt"), path.join(dir, ".env.example"));
    const result = sanitizeTree(dir);
    assert.ok(result.removed.includes(".env.example"));
    assert.ok(!existsSync(path.join(dir, ".env.example")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkRequiredRootFiles reports missing README.md and .env.example", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pack-root-"));
  try {
    assert.deepEqual(checkRequiredRootFiles(dir), [
      "README.md: required at package root but missing",
      ".env.example: required at package root but missing",
    ]);
    writeFileSync(path.join(dir, "README.md"), "r\n");
    writeFileSync(path.join(dir, ".env.example"), "e\n");
    assert.deepEqual(checkRequiredRootFiles(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("SHA256SUMS write+verify round-trip and detect tampering", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sums-test-"));
  writeJson(path.join(dir, "a.json"), { a: 1 });
  writeFileSync(path.join(dir, "b.txt"), "b");
  writeSha256sums(dir);
  assert.deepEqual(checkSha256sums(dir), []);

  writeFileSync(path.join(dir, "b.txt"), "tampered");
  const problems = checkSha256sums(dir);
  assert.ok(problems.some((p) => p.includes("b.txt") && p.includes("mismatch")));

  rmSync(path.join(dir, "b.txt"));
  const missing = checkSha256sums(dir);
  assert.ok(missing.some((p) => p.includes("b.txt") && p.includes("missing")));
});

test("SHA256SUMS verification flags unlisted files", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sums-extra-"));
  writeFileSync(path.join(dir, "a.txt"), "a");
  writeSha256sums(dir);
  writeFileSync(path.join(dir, "extra.txt"), "sneaked in");
  const problems = checkSha256sums(dir);
  assert.ok(problems.some((p) => p.includes("extra.txt") && p.includes("not listed")));
});

test("treeDigestExcept matches treeDigest when exclusions do not exist", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "digest-test-"));
  writeFileSync(path.join(dir, "a.txt"), "a");
  mkdirSync(path.join(dir, "sub"), { recursive: true });
  writeFileSync(path.join(dir, "sub", "b.txt"), "b");
  assert.equal(treeDigestExcept(dir, new Set(["NOPE.json"])), treeDigest(dir));
});

test("treeDigestExcept ignores the excluded file", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "digest-excl-"));
  writeFileSync(path.join(dir, "a.txt"), "a");
  writeFileSync(path.join(dir, "EXPECTATIONS.json"), "{}");
  const without = treeDigestExcept(dir, new Set(["EXPECTATIONS.json"]));
  rmSync(path.join(dir, "EXPECTATIONS.json"));
  assert.equal(without, treeDigest(dir));
});

const PACK_CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "pack-submission.js");

function runPack(dir: string, out: string): { status: number | null; stderr: string } {
  const result = spawnSync("node", [PACK_CLI, "--dir", dir, "--out", out], { encoding: "utf8" });
  return { status: result.status, stderr: result.stderr };
}

/** Builds the smallest package tree that passes the full package validator. */
function buildPackage(dir: string): void {
  writeFileSync(path.join(dir, "README.md"), "A shareable eval package.\n");
  writeFileSync(path.join(dir, ".env.example"), "# no keys required\n");
  mkdirSync(path.join(dir, "tools"), { recursive: true });
  for (const tool of ["grade.sh", "run-controls.sh", "verify-evidence.sh"]) {
    writeFileSync(path.join(dir, "tools", tool), "#!/bin/sh\n");
  }
  const slugs = ["alpha", "bravo", "charlie", "delta", "echo"];
  const tasks = slugs.map((slug) => {
    const taskDir = path.join(dir, "tasks", slug);
    for (const sub of ["task", "grader", "controls", "docs", "evidence"]) {
      mkdirSync(path.join(taskDir, sub), { recursive: true });
    }
    writeFileSync(path.join(taskDir, "TASK.md"), `# ${slug}\n`);
    writeFileSync(path.join(taskDir, "task", "index.ts"), "export {};\n");
    writeFileSync(path.join(taskDir, "grader", "grader.ts"), "export {};\n");
    mkdirSync(path.join(taskDir, "controls", "reference"), { recursive: true });
    writeFileSync(path.join(taskDir, "controls", "reference", "patch.ts"), "patch\n");
    writeJson(path.join(taskDir, "controls", "EXPECTATIONS.json"), { schema_version: 1, case: slug, controls: {} });
    writeFileSync(path.join(taskDir, "docs", "README.md"), "docs\n");
    const ev = path.join(taskDir, "evidence");
    writeJson(path.join(ev, "MANIFEST.json"), { batch: "test-batch" });
    writeFileSync(path.join(ev, "README.md"), "evidence\n");
    mkdirSync(path.join(ev, "submissions", "slot-f"), { recursive: true });
    mkdirSync(path.join(ev, "submissions", "slot-p"), { recursive: true });
    writeFileSync(path.join(ev, "submissions", "slot-f", "index.ts"), "submission-f\n");
    writeFileSync(path.join(ev, "submissions", "slot-p", "index.ts"), "submission-p\n");
    writeJson(path.join(ev, "verdicts", "slot-f.json"), { outcome: "fail" });
    writeJson(path.join(ev, "verdicts", "slot-p.json"), { outcome: "pass" });
    writeSha256sums(ev);
    return {
      slug,
      source_commit: "0".repeat(40),
      task_sha256: sha256Digest(readFileSync(path.join(taskDir, "TASK.md"))),
      workspace_tree_digest: treeDigest(path.join(taskDir, "task")),
      grader_tree_digest: treeDigest(path.join(taskDir, "grader")),
      controls_tree_digest: treeDigestExcept(path.join(taskDir, "controls"), new Set(["EXPECTATIONS.json"])),
      failure_mechanism: "test mechanism",
      evidence: {
        batch: "test-batch",
        plan_digest: null,
        config_digest: null,
        source_package_label: "test-evidence-v1",
        source_package_sha256: null,
        bundle_dir: "test-bundle",
        access: "packaged-inline",
        external_url: null,
        access_note: "bytes ship in the package",
        trials: [
          { slot: "slot-f", label: "trial-000000000001", arm: "arm-a", outcome: "fail", failed_invariants: ["INV-1"], role: "observed-failure" },
          { slot: "slot-p", label: "trial-000000000002", arm: "arm-a", outcome: "pass", failed_invariants: [], role: "counterexample" },
        ],
      },
    };
  });
  writeJson(path.join(dir, "manifest.json"), {
    schema_version: 1,
    package: "test-package",
    selection: "test",
    selected_on: "2026-01-01",
    admission_source: "test",
    tasks,
  });
}

function withPackage(run: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pack-cli-"));
  try {
    buildPackage(dir);
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}.a.zip`, { force: true });
    rmSync(`${dir}.b.zip`, { force: true });
  }
}

test("pack-submission CLI writes a deterministic ZIP for a consistent package", () => {
  withPackage((dir) => {
    const a = runPack(dir, `${dir}.a.zip`);
    assert.equal(a.status, 0, a.stderr);
    const b = runPack(dir, `${dir}.b.zip`);
    assert.equal(b.status, 0, b.stderr);
    assert.ok(readFileSync(`${dir}.a.zip`).equals(readFileSync(`${dir}.b.zip`)));
  });
});

test("pack-submission CLI rejects a tampered task workspace", () => {
  withPackage((dir) => {
    writeFileSync(path.join(dir, "tasks", "alpha", "task", "index.ts"), "tampered\n");
    const result = runPack(dir, `${dir}.a.zip`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tasks\/alpha\/task: tree digest/);
    assert.match(result.stderr, /package validation failed/);
  });
});

test("pack-submission CLI rejects a tampered grader tree", () => {
  withPackage((dir) => {
    writeFileSync(path.join(dir, "tasks", "bravo", "grader", "grader.ts"), "tampered\n");
    const result = runPack(dir, `${dir}.a.zip`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tasks\/bravo\/grader: tree digest/);
  });
});

test("pack-submission CLI rejects a manifest inconsistent with staged bytes", () => {
  withPackage((dir) => {
    writeFileSync(path.join(dir, "tasks", "alpha", "TASK.md"), "# rewritten\n");
    const result = runPack(dir, `${dir}.a.zip`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tasks\/alpha\/TASK\.md: sha256/);
  });
});
