import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildSeedRepo, copySeedTree } from "./seed.js";

function withTmp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-seed-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("seeds regular files and reports the commit head", () => {
  withTmp((dir) => {
    const ws = path.join(dir, "workspace");
    mkdirSync(path.join(ws, "src"), { recursive: true });
    writeFileSync(path.join(ws, "README.md"), "readme\n");
    writeFileSync(path.join(ws, "src", "main.ts"), "export {}\n");

    const seed = buildSeedRepo(ws, path.join(dir, "seed"));
    assert.match(seed.head, /^[0-9a-f]{40}$/);
    assert.deepEqual(seed.trackedPaths, ["README.md", "src/main.ts"]);
    assert.equal(seed.findings.length, 0);
  });
});

test("excludes install residue and non-allowlisted dotfiles at every depth", () => {
  withTmp((dir) => {
    const ws = path.join(dir, "workspace");
    for (const rel of [
      "src/index.ts",
      "node_modules/pkg/index.js",
      "dist/bundle.js",
      "out/report.json",
      "coverage/lcov.info",
      ".env",
      ".DS_Store",
      "src/.hidden",
      "logs/run.log.tmp",
      ".git/config",
      ".gitignore",
      ".npmrc",
    ]) {
      const target = path.join(ws, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, "x\n");
    }

    const seed = buildSeedRepo(ws, path.join(dir, "seed"));
    assert.deepEqual(seed.trackedPaths, [".gitignore", ".npmrc", "logs/run.log.tmp", "src/index.ts"]);
  });
});

function listFiles(dir: string, rel = ""): string[] {
  return readdirSync(path.join(dir, rel), { withFileTypes: true })
    .flatMap((entry) => {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      return entry.isDirectory() ? listFiles(dir, child) : [child];
    })
    .sort();
}

test("expected-tree copy shares the seed filter for dotfiles and coverage", () => {
  withTmp((dir) => {
    const ws = path.join(dir, "workspace");
    for (const rel of [
      "src/index.ts",
      "coverage/lcov.info",
      ".env",
      ".gitignore",
      ".npmrc",
      ".DS_Store",
      "node_modules/pkg/index.js",
    ]) {
      const target = path.join(ws, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, "x\n");
    }

    const expected = path.join(dir, "expected");
    copySeedTree(ws, expected);
    assert.deepEqual(listFiles(expected), [".gitignore", ".npmrc", "src/index.ts"]);

    const seed = buildSeedRepo(ws, path.join(dir, "seed"));
    assert.deepEqual(seed.trackedPaths, listFiles(expected));
  });
});

test("does not follow symlinks or copy special files into the seed", () => {
  withTmp((dir) => {
    const ws = path.join(dir, "workspace");
    mkdirSync(ws, { recursive: true });
    const outside = path.join(dir, "outside-secret.txt");
    writeFileSync(outside, "outside\n");
    writeFileSync(path.join(ws, "real.txt"), "real\n");
    symlinkSync(outside, path.join(ws, "linked.txt"));

    const seed = buildSeedRepo(ws, path.join(dir, "seed"));
    assert.deepEqual(seed.trackedPaths, ["real.txt"]);
    assert.equal(existsSync(path.join(seed.seedDir, "linked.txt")), false);
  });
});

test("extraFiles land in the seed and are tracked", () => {
  withTmp((dir) => {
    const ws = path.join(dir, "workspace");
    mkdirSync(ws, { recursive: true });
    writeFileSync(path.join(ws, "package.json"), "{}\n");

    const seed = buildSeedRepo(ws, path.join(dir, "seed"), {
      extraFiles: { ".npmrc": "offline=true\n", "config/settings.txt": "s\n" },
    });
    assert.deepEqual(seed.trackedPaths, [".npmrc", "config/settings.txt", "package.json"]);
  });
});

test("file modes survive the seed copy", () => {
  withTmp((dir) => {
    const ws = path.join(dir, "workspace");
    mkdirSync(ws, { recursive: true });
    const script = path.join(ws, "tool.sh");
    writeFileSync(script, "#!/bin/sh\nexit 0\n");
    chmodSync(script, 0o755);

    const seedDir = path.join(dir, "seed");
    const seed = buildSeedRepo(ws, seedDir);
    assert.equal(seed.trackedPaths.length, 1);
    // The copied file keeps its mode, and git records the executable bit.
    assert.equal(statSync(path.join(seedDir, "tool.sh")).mode & 0o777, 0o755);
    const index = execFileSync("git", ["-C", seedDir, "ls-files", "-s"], { encoding: "utf8" });
    assert.match(index, /^100755 [0-9a-f]{40} 0\ttool\.sh$/m);
  });
});
