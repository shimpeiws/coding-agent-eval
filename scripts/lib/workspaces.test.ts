import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { RunResult } from "./exec.js";
import {
  readLockfile,
  uncoveredPackages,
  workspaceDependencyProblems,
  workspaceFailureReasons,
  workspaceOk,
  type WorkspaceCheck,
} from "./workspaces.js";

function result(ok: boolean, stdout = "", stderr = ""): RunResult {
  return { status: ok ? 0 : 1, stdout, stderr, ok };
}

function check(overrides: Partial<WorkspaceCheck> = {}): WorkspaceCheck {
  return {
    slug: "demo",
    findings: [],
    dependencyProblems: [],
    install: result(true),
    publicTests: result(true),
    ...overrides,
  };
}

test("workspaceOk is true when install and public tests pass with no findings", () => {
  assert.equal(workspaceOk(check()), true);
});

test("workspaceOk is false when an isolation finding is present", () => {
  const findings = [{ path: "src/notes.md", reason: "contains private marker" }];
  assert.equal(workspaceOk(check({ findings })), false);
});

test("workspaceOk is false when a dependency is not covered by the root lockfile", () => {
  assert.equal(workspaceOk(check({ dependencyProblems: ["left-pad@1.3.0 is not pinned"] })), false);
});

test("workspaceOk is false when the install fails", () => {
  assert.equal(workspaceOk(check({ install: result(false) })), false);
});

test("workspaceOk is false when the public tests fail", () => {
  assert.equal(workspaceOk(check({ publicTests: result(false) })), false);
});

test("workspaceOk is false when the public tests did not run", () => {
  assert.equal(workspaceOk(check({ publicTests: undefined })), false);
});

test("workspaceOk is false when the install did not run", () => {
  assert.equal(workspaceOk(check({ install: undefined })), false);
});

test("workspaceFailureReasons is empty for a passing check", () => {
  assert.deepEqual(workspaceFailureReasons(check()), []);
});

test("workspaceFailureReasons names each isolation finding", () => {
  const findings = [
    { path: "src/notes.md", reason: "contains private marker" },
    { path: "grader", reason: "forbidden directory" },
  ];
  assert.deepEqual(workspaceFailureReasons(check({ findings })), [
    "isolation: src/notes.md: contains private marker",
    "isolation: grader: forbidden directory",
  ]);
});

test("workspaceFailureReasons reports a dependency problem and not an install failure", () => {
  const reasons = workspaceFailureReasons(
    check({
      dependencyProblems: ["left-pad@1.3.0 is not pinned by the root lockfile"],
      install: undefined,
    }),
  );
  assert.deepEqual(reasons, ["dependencies: left-pad@1.3.0 is not pinned by the root lockfile"]);
});

test("workspaceFailureReasons reports an install failure and its output", () => {
  const reasons = workspaceFailureReasons(check({ install: result(false, "", "npm error boom\n"), publicTests: undefined }));
  assert.equal(reasons[0], "install failed");
  assert.equal(reasons.includes("npm error boom"), true);
  assert.equal(reasons.includes("public tests did not run"), false);
});

test("workspaceFailureReasons reports a public test failure and its output", () => {
  const reasons = workspaceFailureReasons(check({ publicTests: result(false, "TS2307: Cannot find module\n") }));
  assert.equal(reasons[0], "public tests failed");
  assert.equal(reasons.includes("TS2307: Cannot find module"), true);
});

test("workspaceFailureReasons notes when the public tests did not run", () => {
  assert.deepEqual(workspaceFailureReasons(check({ publicTests: undefined })), ["public tests did not run"]);
});

test("workspaceFailureReasons bounds large output with a truncation note", () => {
  const lineCount = 100;
  const stdout = Array.from({ length: lineCount }, (_value, index) => `line ${index}`).join("\n");
  const reasons = workspaceFailureReasons(check({ publicTests: result(false, stdout) }));
  const more = reasons.filter((reason) => /more line\(s\)/.test(reason));
  assert.equal(more.length, 1);
  assert.match(more[0] ?? "", /\(40 more line\(s\)\)/);
});

test("uncoveredPackages is empty when the root lockfile pins the same packages", () => {
  const lock = { "node_modules/typescript": { version: "5.9.2", integrity: "sha512-a" } };
  assert.deepEqual(uncoveredPackages(lock, lock), []);
});

test("uncoveredPackages names a package the root lockfile does not have", () => {
  const workspace = { "node_modules/left-pad": { version: "1.3.0", integrity: "sha512-b" } };
  assert.deepEqual(uncoveredPackages(workspace, {}), ["left-pad@1.3.0"]);
});

test("uncoveredPackages names a package the root lockfile pins differently", () => {
  const workspace = { "node_modules/typescript": { version: "5.9.2", integrity: "sha512-a" } };
  const root = { "node_modules/typescript": { version: "5.4.0", integrity: "sha512-c" } };
  assert.deepEqual(uncoveredPackages(workspace, root), ["typescript@5.9.2"]);
});

test("uncoveredPackages ignores the workspace's own lockfile entry", () => {
  const workspace = { "": { version: "0.1.0" }, "node_modules/typescript": { version: "5.9.2" } };
  const root = { "node_modules/typescript": { version: "5.9.2" } };
  assert.deepEqual(uncoveredPackages(workspace, root), []);
});

test("uncoveredPackages accepts a root entry nested under another dependency", () => {
  const workspace = { "node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  const root = {
    "node_modules/a": { version: "2.0.0" },
    "node_modules/a/node_modules/b": { version: "1.0.0", integrity: "sha512-x" },
  };
  assert.deepEqual(uncoveredPackages(workspace, root), []);
});

test("uncoveredPackages still names a nested entry pinned differently", () => {
  const workspace = { "node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  const root = {
    "node_modules/a": { version: "2.0.0" },
    "node_modules/a/node_modules/b": { version: "1.0.0", integrity: "sha512-y" },
  };
  assert.deepEqual(uncoveredPackages(workspace, root), ["b@1.0.0"]);
});

test("uncoveredPackages does not count a package nested under an optional ancestor", () => {
  const workspace = { "node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  const root = {
    "node_modules/a": { version: "2.0.0", optional: true },
    "node_modules/a/node_modules/b": { version: "1.0.0", integrity: "sha512-x" },
  };
  assert.deepEqual(uncoveredPackages(workspace, root), ["b@1.0.0"]);
});

test("uncoveredPackages does not count a package nested under a platform-skipped ancestor", () => {
  const workspace = { "node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  const root = {
    "node_modules/a": { version: "2.0.0", os: ["not-a-real-os"] },
    "node_modules/a/node_modules/b": { version: "1.0.0", integrity: "sha512-x" },
  };
  assert.deepEqual(uncoveredPackages(workspace, root), ["b@1.0.0"]);
});

test("uncoveredPackages does not count an optional or platform-skipped root entry", () => {
  const workspace = {
    "node_modules/opt": { version: "1.0.0" },
    "node_modules/gated": { version: "2.0.0" },
  };
  const root = {
    "node_modules/opt": { version: "1.0.0", optional: true },
    "node_modules/gated": { version: "2.0.0", cpu: ["not-a-real-cpu"] },
  };
  assert.deepEqual(uncoveredPackages(workspace, root), ["opt@1.0.0", "gated@2.0.0"]);
});

test("uncoveredPackages accepts a root entry whose platform list includes this platform", () => {
  const workspace = { "node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  const root = {
    "node_modules/a": { version: "2.0.0", os: [process.platform] },
    "node_modules/a/node_modules/b": { version: "1.0.0", integrity: "sha512-x" },
    "node_modules/b": { version: "9.9.9", os: ["not-a-real-os"] },
  };
  assert.deepEqual(uncoveredPackages(workspace, root), []);
});

test("uncoveredPackages does not count an entry whose ancestor is absent from the lockfile", () => {
  const workspace = { "node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  const root = { "node_modules/a/node_modules/b": { version: "1.0.0", integrity: "sha512-x" } };
  assert.deepEqual(uncoveredPackages(workspace, root), ["b@1.0.0"]);
});

test("readLockfile returns undefined for a missing or unparseable lockfile", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "lockfile-"));
  try {
    assert.equal(readLockfile(path.join(dir, "absent.json")), undefined);
    writeFileSync(path.join(dir, "broken.json"), "{ not json", "utf8");
    assert.equal(readLockfile(path.join(dir, "broken.json")), undefined);
    writeFileSync(path.join(dir, "unrelated.json"), JSON.stringify({ name: "x" }), "utf8");
    assert.equal(readLockfile(path.join(dir, "unrelated.json")), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("workspaceDependencyProblems asks for a workspace lockfile when none is committed", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "root-"));
  const workspace = mkdtempSync(path.join(os.tmpdir(), "workspace-"));
  try {
    const problems = workspaceDependencyProblems("demo", workspace, root);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /has no readable package-lock\.json/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("workspaceDependencyProblems names the workspace package the root lockfile misses", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "root-"));
  const workspace = mkdtempSync(path.join(os.tmpdir(), "workspace-"));
  try {
    mkdirSync(workspace, { recursive: true });
    writeFileSync(
      path.join(root, "package-lock.json"),
      JSON.stringify({ packages: { "node_modules/typescript": { version: "5.9.2" } } }),
      "utf8",
    );
    writeFileSync(
      path.join(workspace, "package-lock.json"),
      JSON.stringify({
        packages: {
          "": { version: "0.1.0" },
          "node_modules/typescript": { version: "5.9.2" },
          "node_modules/left-pad": { version: "1.3.0" },
        },
      }),
      "utf8",
    );
    const problems = workspaceDependencyProblems("demo", workspace, root);
    assert.equal(problems.length, 1);
    assert.equal(
      problems[0],
      'left-pad@1.3.0 is not pinned by the root lockfile: declare it in the root package.json so "npm ci" caches its tarball',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});
