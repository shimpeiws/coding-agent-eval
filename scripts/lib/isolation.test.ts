import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { scanWorkspace } from "./isolation.js";

function withTempDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-isolation-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("scanWorkspace accepts a clean workspace", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "src"));
    writeFileSync(path.join(dir, "src", "index.ts"), "export const value = 1;\n");
    writeFileSync(path.join(dir, "README.md"), "An evaluation workspace.\n");
    assert.deepEqual(scanWorkspace(dir), []);
  });
});

test("scanWorkspace reports a private marker in file content", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "notes.md"), "see the reference solution for details\n");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.reason ?? "", /reference solution/);
  });
});

test("scanWorkspace reports forbidden directories", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "grader"));
    writeFileSync(path.join(dir, "grader", "index.ts"), "export {};\n");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.reason ?? "", /forbidden directory/);
  });
});

test("scanWorkspace ignores build and dependency directories", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "node_modules"));
    writeFileSync(path.join(dir, "node_modules", "pkg.md"), "reference solution\n");
    assert.deepEqual(scanWorkspace(dir), []);
  });
});

test("scanWorkspace reports forbidden files by name", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "case.json"), "{}");
    writeFileSync(path.join(dir, "provenance.md"), "history\n");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 2);
    assert.equal(findings.every((finding) => /forbidden file/.test(finding.reason)), true);
  });
});

test("scanWorkspace reports a maintainer-only review.md", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "review.md"), "review record\n");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.reason ?? "", /forbidden file/);
  });
});

test("scanWorkspace reports a nested forbidden directory", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "src", "controls"), { recursive: true });
    writeFileSync(path.join(dir, "src", "controls", "reference.ts"), "export {};\n");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.path, "src/controls");
    assert.match(findings[0]?.reason ?? "", /forbidden directory/);
  });
});

test("scanWorkspace reports forbidden names inside a skipped directory", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "dist", "controls"), { recursive: true });
    writeFileSync(path.join(dir, "dist", "controls", "reference.ts"), "export {};\n");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.path, "dist/controls");
    assert.match(findings[0]?.reason ?? "", /forbidden directory/);
  });
});

test("scanWorkspace reports forbidden files inside a name-scanned directory", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "dist", "pkg"), { recursive: true });
    writeFileSync(path.join(dir, "dist", "pkg", "case.json"), "{}");
    const findings = scanWorkspace(dir);
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.path, "dist/pkg/case.json");
    assert.match(findings[0]?.reason ?? "", /forbidden file/);
  });
});

test("scanWorkspace reports reserved names inside dependency directories when asked", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "node_modules", "widget", "controls"), { recursive: true });
    writeFileSync(path.join(dir, "node_modules", "widget", "case.json"), "{}");
    writeFileSync(path.join(dir, "node_modules", "widget", "controls", "index.js"), "export {};\n");
    const findings = scanWorkspace(dir, { includeDependencyDirs: true });
    assert.equal(findings.length, 2);
    assert.equal(findings.every((finding) => /forbidden/.test(finding.reason)), true);
  });
});

test("scanWorkspace ignores installed dependency directories by default", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "node_modules", "widget", "controls"), { recursive: true });
    writeFileSync(path.join(dir, "node_modules", "widget", "case.json"), "{}");
    assert.deepEqual(scanWorkspace(dir), []);
  });
});

test("scanWorkspace reports symbolic links instead of following them", () => {
  withTempDir((dir) => {
    const outside = path.join(dir, "..", `outside-${path.basename(dir)}`);
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, path.join(dir, "link"));
    const findings = scanWorkspace(dir);
    const link = findings.find((finding) => finding.path === "link");
    assert.notEqual(link, undefined);
    assert.match(link?.reason ?? "", /symbolic link/);
    rmSync(outside, { recursive: true, force: true });
  });
});
