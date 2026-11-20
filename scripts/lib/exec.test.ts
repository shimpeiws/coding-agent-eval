import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { dependencyProblems, installOffline, installProblems, lockfileProblems } from "./exec.js";

function withPackageJson(contents: string, run: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-exec-"));
  try {
    writeFileSync(path.join(dir, "package.json"), contents);
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("dependencyProblems accepts registry sources", () => {
  withPackageJson(
    JSON.stringify({
      dependencies: { left: "^1.2.3", right: "1.0.0", any: "*", alias: "npm:other@^2.0.0" },
      devDependencies: { dev: "~4.5.6" },
    }),
    (dir) => {
      assert.deepEqual(dependencyProblems(dir), []);
    },
  );
});

test("dependencyProblems reports non-registry sources", () => {
  withPackageJson(
    JSON.stringify({
      dependencies: { local: "file:../secret", git: "git+https://example.com/x.git", url: "https://example.com/x.tgz" },
      devDependencies: { relative: "./vendor/pkg", workspace: "workspace:*" },
    }),
    (dir) => {
      const problems = dependencyProblems(dir);
      assert.equal(problems.length, 5);
      assert.equal(problems.every((problem) => /non-registry source/.test(problem)), true);
    },
  );
});

test("dependencyProblems reports a missing or unreadable manifest as empty", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-exec-"));
  try {
    assert.deepEqual(dependencyProblems(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dependencyProblems reports an npm alias that embeds a non-registry source", () => {
  withPackageJson(
    JSON.stringify({ dependencies: { aliased: "npm:widget@file:../secret", scoped: "npm:@scope/widget@^1.0.0" } }),
    (dir) => {
      const problems = dependencyProblems(dir);
      assert.equal(problems.length, 1);
      assert.match(problems[0] ?? "", /non-registry source/);
    },
  );
});

test("lockfileProblems reports non-registry lockfile sources", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-exec-"));
  try {
    writeFileSync(
      path.join(dir, "package-lock.json"),
      JSON.stringify({
        packages: {
          "": { name: "root", version: "1.0.0" },
          "node_modules/ok": { version: "1.0.0", resolved: "https://registry.npmjs.org/ok/-/ok-1.0.0.tgz" },
          "node_modules/local": { version: "file:../secret", link: true },
          "node_modules/gitdep": { resolved: "git+https://example.com/x.git" },
        },
      }),
    );
    const problems = lockfileProblems(dir);
    assert.equal(problems.length, 3);
    assert.equal(problems.every((problem) => /package-lock/.test(problem)), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("lockfileProblems accepts registry mirrors over https", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-exec-"));
  try {
    writeFileSync(
      path.join(dir, "package-lock.json"),
      JSON.stringify({
        packages: {
          "node_modules/mirrored": { version: "1.0.0", resolved: "https://npm.example.com/mirrored/-/mirrored-1.0.0.tgz" },
        },
      }),
    );
    assert.deepEqual(lockfileProblems(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dependencyProblems includes lockfile problems", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-exec-"));
  try {
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ dependencies: { left: "^1.2.3" } }));
    writeFileSync(
      path.join(dir, "package-lock.json"),
      JSON.stringify({ dependencies: { bad: { version: "1.0.0", resolved: "git+https://example.com/x.git" } } }),
    );
    const problems = dependencyProblems(dir);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /package-lock/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("installOffline refuses a manifest with a non-registry dependency", () => {
  withPackageJson(JSON.stringify({ dependencies: { local: "file:../secret" } }), (dir) => {
    const result = installOffline(dir);
    assert.equal(result.ok, false);
    assert.match(result.stderr, /refusing to install/);
  });
});

test("installOffline refuses declared dependencies without a committed lockfile", () => {
  withPackageJson(JSON.stringify({ dependencies: { typescript: "5.9.2" } }), (dir) => {
    const result = installOffline(dir);
    assert.equal(result.ok, false);
    assert.match(result.stderr, /package-lock\.json is missing/);
  });
});

test("installProblems accepts a dependency-free manifest without a lockfile", () => {
  withPackageJson(JSON.stringify({ name: "empty", version: "1.0.0" }), (dir) => {
    assert.deepEqual(installProblems(dir), []);
  });
});

test("installProblems accepts declared dependencies covered by a lockfile", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-exec-"));
  try {
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ dependencies: { ok: "1.0.0" } }));
    writeFileSync(
      path.join(dir, "package-lock.json"),
      JSON.stringify({
        packages: {
          "": { name: "root", version: "1.0.0" },
          "node_modules/ok": { version: "1.0.0", resolved: "https://registry.npmjs.org/ok/-/ok-1.0.0.tgz" },
        },
      }),
    );
    assert.deepEqual(installProblems(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
