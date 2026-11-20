import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { treeDigest } from "../../runner/lib/trial.js";
import { scanWorkspace } from "./isolation.js";
import { loadSelectionManifest, selectionManifestPath, type SelectionManifest } from "./submission-manifest.js";

/** Shared helpers for submission staging, packaging, and verification. */

export function sha256Hex(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

export function sha256Digest(content: Buffer | string): string {
  return `sha256:${sha256Hex(content)}`;
}

export { treeDigest };

/**
 * Paths removed when a tree enters the shareable package. `.npmrc` is dropped
 * because trial-time files pin a host-local npm cache and force offline
 * installs; `.git`/`node_modules`/`dist`/`prepared` are regenerable or
 * unshareable; raw logs and OS cruft are never shared.
 */
const SANITIZE_NAMES = new Set([".git", "node_modules", "prepared", "dist", "coverage", ".eval-cache", ".yuurei"]);
const SANITIZE_FILES = new Set([".npmrc", ".DS_Store"]);

export interface SanitizeResult {
  removed: string[];
}

/** Removes unshareable entries in place; returns the relative paths removed (sorted). */
export function sanitizeTree(dir: string): SanitizeResult {
  const removed: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const full = path.join(dir, child);
      if (entry.isDirectory()) {
        if (SANITIZE_NAMES.has(entry.name)) {
          rmSync(full, { recursive: true, force: true });
          removed.push(child);
          continue;
        }
        walk(child);
        continue;
      }
      // The ".env.example" exemption applies to regular files only: a symlink
      // with that name is removed like any other .env-prefixed entry, because
      // the packaged symlink would escape digest coverage (scanSubmission
      // still rejects it at the final gate).
      if (
        SANITIZE_FILES.has(entry.name) ||
        entry.name.endsWith(".log") ||
        (entry.name.startsWith(".env") && !(entry.name === ".env.example" && entry.isFile()))
      ) {
        rmSync(full, { force: true });
        removed.push(child);
      }
    }
  };
  walk("");
  removed.sort();
  return { removed };
}

/** Sorted `sha256  <relpath>` lines covering every regular file under dir except excluded names. */
export function sha256sums(dir: string, options: { exclude?: ReadonlySet<string> } = {}): string[] {
  const exclude = options.exclude ?? new Set<string>();
  const lines: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const full = path.join(dir, child);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(child);
        continue;
      }
      if (!entry.isFile() || exclude.has(child)) continue;
      lines.push(`${sha256Hex(readFileSync(full))}  ${child}`);
    }
  };
  walk("");
  return lines.sort();
}

/** Verifies `sha256  <relpath>` lines against the files under dir. */
export function verifySha256sums(dir: string, lines: readonly string[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (match === null) {
      problems.push(`malformed SHA256SUMS line: ${line.slice(0, 80)}`);
      continue;
    }
    const [, digest, rel] = match;
    if (rel === undefined || digest === undefined) continue;
    seen.add(rel);
    const full = path.join(dir, rel);
    if (!existsSync(full) || !lstatSync(full).isFile()) {
      problems.push(`${rel}: listed in SHA256SUMS but missing`);
      continue;
    }
    const actual = sha256Hex(readFileSync(full));
    if (actual !== digest) {
      problems.push(`${rel}: sha256 mismatch (listed ${digest}, actual ${actual})`);
    }
  }
  for (const line of sha256sums(dir, { exclude: new Set(["SHA256SUMS"]) })) {
    const rel = line.slice(66);
    if (!seen.has(rel)) problems.push(`${rel}: present but not listed in SHA256SUMS`);
  }
  return problems;
}

/** Writes a SHA256SUMS file covering dir, excluding the sums file itself. */
export function writeSha256sums(dir: string): number {
  const lines = sha256sums(dir, { exclude: new Set(["SHA256SUMS"]) });
  writeFileSync(path.join(dir, "SHA256SUMS"), `${lines.join("\n")}\n`, "utf8");
  return lines.length;
}

/** Reads and verifies an existing SHA256SUMS file. */
export function checkSha256sums(dir: string): string[] {
  const file = path.join(dir, "SHA256SUMS");
  if (!existsSync(file)) return [`${dir}: SHA256SUMS not found`];
  return verifySha256sums(dir, readFileSync(file, "utf8").split("\n").filter((l) => l.trim().length > 0));
}

export function copyTree(src: string, dst: string): void {
  rmSync(dst, { recursive: true, force: true });
  mkdirSync(path.dirname(dst), { recursive: true });
  cpSync(src, dst, { recursive: true });
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function readJsonFile<T = unknown>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

/** Every regular file under dir as sorted relative paths. */
export function listFiles(dir: string): string[] {
  const files: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files.push(child);
    }
  };
  walk("");
  return files.sort();
}

/** treeDigest over a directory, skipping the named relative paths (e.g. generated files). */
export function treeDigestExcept(dir: string, exclude: ReadonlySet<string>): string {
  const manifest = new Map<string, { digest: string; mode: number }>();
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (exclude.has(child)) continue;
      const full = path.join(dir, child);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) {
        manifest.set(child, { digest: sha256Hex(readFileSync(full)), mode: statSync(full).mode });
      }
    }
  };
  walk("");
  const lines = [...manifest.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([rel, e]) => `${rel}:${e.digest}:${e.mode}`);
  return `sha256:${sha256Hex(lines.join("\n"))}`;
}

/** Files the Instructions require at the ZIP root. */
export const REQUIRED_ROOT_FILES = ["README.md", ".env.example"];

/** Reports which of the required ZIP-root files are missing from the staged tree. */
export function checkRequiredRootFiles(dir: string): string[] {
  return REQUIRED_ROOT_FILES.filter((f) => !existsSync(path.join(dir, f))).map(
    (f) => `${f}: required at package root but missing`,
  );
}

/**
 * Validates a staged `submission/` tree against its selection manifest:
 * the required root files, the five staged task directories, the frozen
 * digests of every staged subtree, the evidence structure and checksums,
 * and the packaged tools.
 * Returns a list of problems; empty means the package is internally
 * consistent.
 */
export function validateSubmissionPackage(dir: string): { problems: string[]; manifest: SelectionManifest | undefined } {
  const problems: string[] = checkRequiredRootFiles(dir);
  const { manifest, problems: manifestProblems } = loadSelectionManifest(selectionManifestPath(dir));
  if (manifest === undefined) return { problems: [...problems, ...manifestProblems], manifest: undefined };

  const tasksDir = path.join(dir, "tasks");
  const staged = existsSync(tasksDir)
    ? readdirSync(tasksDir).filter((e) => {
        const full = path.join(tasksDir, e);
        return lstatSync(full).isDirectory();
      })
    : [];
  const expectedSlugs = new Set(manifest.tasks.map((t) => t.slug));
  for (const slug of staged) {
    if (!expectedSlugs.has(slug)) problems.push(`tasks/${slug}: staged task not in selection manifest`);
  }

  for (const task of manifest.tasks) {
    const taskDir = path.join(tasksDir, task.slug);
    const where = `tasks/${task.slug}`;
    if (!existsSync(taskDir)) {
      problems.push(`${where}: not staged`);
      continue;
    }
    const taskFile = path.join(taskDir, "TASK.md");
    if (!existsSync(taskFile)) {
      problems.push(`${where}/TASK.md: missing`);
    } else if (sha256Digest(readFileSync(taskFile)) !== task.task_sha256) {
      problems.push(`${where}/TASK.md: sha256 does not match manifest task_sha256`);
    }
    const digestChecks: [string, string, string, ReadonlySet<string>][] = [
      ["task", task.workspace_tree_digest, "workspace_tree_digest", new Set()],
      ["grader", task.grader_tree_digest, "grader_tree_digest", new Set()],
      ["controls", task.controls_tree_digest, "controls_tree_digest", new Set(["EXPECTATIONS.json"])],
    ];
    for (const [sub, want, field, exclude] of digestChecks) {
      const target = path.join(taskDir, sub);
      if (!existsSync(target)) {
        problems.push(`${where}/${sub}: missing`);
        continue;
      }
      const actual = exclude.size === 0 ? treeDigest(target) : treeDigestExcept(target, exclude);
      if (actual !== want) problems.push(`${where}/${sub}: tree digest ${actual} != manifest ${field} ${want}`);
    }
    // The agent-visible tree must satisfy the same isolation contract as a
    // source workspace — no grader/controls/provenance drift inside.
    if (existsSync(path.join(taskDir, "task"))) {
      for (const finding of scanWorkspace(path.join(taskDir, "task"))) {
        problems.push(`${where}/task: ${finding.reason}`);
      }
    }
    for (const required of [
      "controls/EXPECTATIONS.json",
      "evidence/MANIFEST.json",
      "evidence/SHA256SUMS",
      "evidence/README.md",
      "docs/README.md",
    ]) {
      if (!existsSync(path.join(taskDir, required))) problems.push(`${where}/${required}: missing`);
    }
    const evidenceDir = path.join(taskDir, "evidence");
    if (existsSync(evidenceDir)) {
      for (const problem of checkSha256sums(evidenceDir)) problems.push(`${where}/evidence: ${problem}`);
      for (const trial of task.evidence.trials) {
        if (!existsSync(path.join(evidenceDir, "submissions", trial.slot))) {
          problems.push(`${where}/evidence/submissions/${trial.slot}: missing packaged submission`);
        }
        if (!existsSync(path.join(evidenceDir, "verdicts", `${trial.slot}.json`))) {
          problems.push(`${where}/evidence/verdicts/${trial.slot}.json: missing recorded verdict`);
        }
      }
      const extraSubs = existsSync(path.join(evidenceDir, "submissions"))
        ? readdirSync(path.join(evidenceDir, "submissions")).filter((e) => !task.evidence.trials.some((t) => t.slot === e))
        : [];
      for (const extra of extraSubs) problems.push(`${where}/evidence/submissions/${extra}: not in selection manifest`);
    }
  }

  for (const tool of ["grade.sh", "run-controls.sh", "verify-evidence.sh"]) {
    if (!existsSync(path.join(dir, "tools", tool))) problems.push(`tools/${tool}: missing`);
  }
  return { problems, manifest };
}
