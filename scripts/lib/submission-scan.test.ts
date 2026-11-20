import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scanSubmission } from "./submission-scan.js";

function withTempDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-submission-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function makeTask(dir: string, slug: string): string {
  const taskDir = path.join(dir, "tasks", slug);
  for (const sub of ["task", "grader", "controls"]) {
    mkdirSync(path.join(taskDir, sub), { recursive: true });
  }
  return taskDir;
}

test("scanSubmission accepts a clean staged task", () => {
  withTempDir((dir) => {
    const taskDir = makeTask(dir, "example-task");
    writeFileSync(path.join(taskDir, "task", "README.md"), "A task.\n");
    writeFileSync(path.join(dir, "README.md"), "A shareable eval package.\n");
    const result = scanSubmission(dir);
    assert.deepEqual(result.findings, []);
    assert.equal(result.taskCount, 1);
  });
});

// Secret-shaped fixtures are assembled so no credential-shaped literal is
// committed to the repository (gitleaks scans this file too).
const FAKE_API_KEY = "sk-" + "abcdefghijklmnop1234";
const FAKE_GITHUB_TOKEN = "ghp_" + "abcdefghijklmnop1234";

test("scanSubmission flags credential-shaped tokens", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "notes.md"), `key: ${FAKE_API_KEY}\n`);
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.reason ?? "", /API key/);
  });
});

test("scanSubmission flags GitHub tokens and private keys", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "a.txt"), `${FAKE_GITHUB_TOKEN}\n`);
    writeFileSync(path.join(dir, "b.pem"), "-----BEGIN " + "RSA PRIVATE KEY-----\n");
    const reasons = scanSubmission(dir).findings.map((f) => f.reason);
    assert.equal(reasons.length, 2);
    assert.match(reasons.join("\n"), /GitHub token/);
    assert.match(reasons.join("\n"), /key material/);
  });
});

test("scanSubmission flags host paths", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "run.md"), "ran from /Users/operator/eval\n");
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.reason ?? "", /host path/);
  });
});

test("scanSubmission flags maintainer-only files, env files, key files, and raw logs", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "case.json"), "{}");
    writeFileSync(path.join(dir, "provenance.md"), "history\n");
    writeFileSync(path.join(dir, ".env"), "X=1\n");
    writeFileSync(path.join(dir, "run.log"), "raw\n");
    writeFileSync(path.join(dir, "cert.key"), "k\n");
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 5);
  });
});

test("scanSubmission allows .env.example but still flags other env files", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, ".env.example"), "# no keys required\n");
    writeFileSync(path.join(dir, ".env"), "X=1\n");
    writeFileSync(path.join(dir, ".env.production"), "Y=1\n");
    writeFileSync(path.join(dir, ".envrc"), "Z=1\n");
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 2);
    assert.ok(findings.every((f) => f.path !== ".env.example"));
    assert.ok(findings.some((f) => f.path === ".env"));
    assert.ok(findings.some((f) => f.path === ".env.production"));
  });
});

test("scanSubmission still content-scans an exempted .env.example", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, ".env.example"), `KEY=${FAKE_API_KEY}\n`);
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.path, ".env.example");
    assert.match(findings[0]?.reason ?? "", /API key/);
  });
});

test("scanSubmission flags symlinks and dependency directories", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "target.txt"), "x\n");
    symlinkSync(path.join(dir, "target.txt"), path.join(dir, "link.txt"));
    mkdirSync(path.join(dir, "node_modules"));
    const reasons = scanSubmission(dir).findings.map((f) => f.reason);
    assert.equal(reasons.length, 2);
    assert.match(reasons.join("\n"), /symbolic link/);
    assert.match(reasons.join("\n"), /dependency directory/);
  });
});

test("scanSubmission flags binary and unreadable files", () => {
  withTempDir((dir) => {
    writeFileSync(path.join(dir, "blob.bin"), Buffer.from([0x61, 0x00, 0x62]));
    writeFileSync(path.join(dir, "locked.txt"), "secret?\n");
    chmodSync(path.join(dir, "locked.txt"), 0o000);
    const reasons = scanSubmission(dir).findings.map((f) => f.reason);
    assert.match(reasons.join("\n"), /binary/);
    const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
    if (!isRoot) {
      assert.match(reasons.join("\n"), /could not be read/);
    }
    chmodSync(path.join(dir, "locked.txt"), 0o644);
  });
});

test("scanSubmission tolerates a dangling symlink under tasks/", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "tasks"));
    symlinkSync(path.join(dir, "tasks", "nonexistent-target"), path.join(dir, "tasks", "dangling"));
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.reason ?? "", /symbolic link/);
  });
});

test("scanSubmission does not follow a directory symlink under tasks/", () => {
  withTempDir((dir) => {
    const outside = mkdtempSync(path.join(os.tmpdir(), "eval-outside-"));
    try {
      writeFileSync(path.join(outside, "outside-secret.txt"), `${FAKE_API_KEY}\n`);
      mkdirSync(path.join(dir, "tasks"));
      symlinkSync(outside, path.join(dir, "tasks", "linked-task"));
      const findings = scanSubmission(dir).findings;
      assert.equal(findings.length, 1);
      assert.match(findings[0]?.reason ?? "", /symbolic link/);
      assert.equal(
        findings.some((finding) => finding.path.includes("outside-secret")),
        false,
      );
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

test("scanSubmission flags a task missing required directories", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "tasks", "half-task", "task"), { recursive: true });
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 2);
    assert.match(findings.map((f) => f.reason).join("\n"), /"grader\/"/);
    assert.match(findings.map((f) => f.reason).join("\n"), /"controls\/"/);
  });
});

test("scanSubmission flags undeclared entries in a task directory", () => {
  withTempDir((dir) => {
    const taskDir = makeTask(dir, "fat-task");
    mkdirSync(path.join(taskDir, "notes"));
    writeFileSync(path.join(taskDir, "extra.md"), "not in the layout contract\n");
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 2);
    assert.ok(findings.every((f) => f.reason.includes("undeclared entry")));
  });
});

test("scanSubmission applies workspace isolation inside each task tree", () => {
  withTempDir((dir) => {
    const taskDir = makeTask(dir, "leaky-task");
    mkdirSync(path.join(taskDir, "task", "grader"));
    writeFileSync(path.join(taskDir, "task", "notes.md"), "see the reference solution\n");
    const findings = scanSubmission(dir).findings;
    assert.equal(findings.length, 2);
    assert.match(findings.map((f) => f.reason).join("\n"), /agent-visible tree/);
  });
});

test("scanSubmission ignores non-directory entries under tasks/", () => {
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "tasks"));
    writeFileSync(path.join(dir, "tasks", "README.md"), "task index\n");
    const result = scanSubmission(dir);
    assert.equal(result.taskCount, 0);
    assert.deepEqual(result.findings, []);
  });
});

test("check-submission CLI fails when the selection manifest is missing", () => {
  withTempDir((dir) => {
    const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "check-submission.js");
    const result = spawnSync("node", [cli, "--dir", dir], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /manifest not found/);
  });
});
