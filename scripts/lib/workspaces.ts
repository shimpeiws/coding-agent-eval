import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { prepareCase } from "./case-actions.js";
import { loadCase } from "./case-manifest.js";
import { run, type RunResult } from "./exec.js";
import type { IsolationFinding } from "./isolation.js";
import { caseDir, repoRoot } from "./paths.js";

export interface WorkspaceCheck {
  slug: string;
  findings: IsolationFinding[];
  dependencyProblems: string[];
  install?: RunResult;
  publicTests?: RunResult;
}

interface LockedPackage {
  version?: unknown;
  integrity?: unknown;
  optional?: unknown;
  os?: unknown;
  cpu?: unknown;
  libc?: unknown;
}

const MAX_OUTPUT_LINES = 60;

export function workspaceOk(check: WorkspaceCheck): boolean {
  return (
    check.findings.length === 0 &&
    check.dependencyProblems.length === 0 &&
    check.install?.ok === true &&
    check.publicTests !== undefined &&
    check.publicTests.ok
  );
}

function outputLines(result: RunResult): string[] {
  const lines: string[] = [];
  for (const text of [result.stderr, result.stdout]) {
    for (const line of text.split("\n")) {
      const trimmed = line.trimEnd();
      if (trimmed.length > 0) lines.push(trimmed);
    }
  }
  if (lines.length <= MAX_OUTPUT_LINES) return lines;
  return [...lines.slice(0, MAX_OUTPUT_LINES), `... (${lines.length - MAX_OUTPUT_LINES} more line(s))`];
}

export function workspaceFailureReasons(check: WorkspaceCheck): string[] {
  const reasons: string[] = [];
  for (const finding of check.findings) {
    reasons.push(`isolation: ${finding.path}: ${finding.reason}`);
  }
  for (const problem of check.dependencyProblems) {
    reasons.push(`dependencies: ${problem}`);
  }
  if (check.install === undefined) {
    if (check.dependencyProblems.length === 0 && check.findings.length === 0) {
      reasons.push("install did not run");
    }
  } else if (!check.install.ok) {
    reasons.push("install failed");
    reasons.push(...outputLines(check.install));
  }
  if (check.publicTests === undefined) {
    if (
      check.findings.length === 0 &&
      check.dependencyProblems.length === 0 &&
      check.install?.ok === true
    ) {
      reasons.push("public tests did not run");
    }
  } else if (!check.publicTests.ok) {
    reasons.push("public tests failed");
    reasons.push(...outputLines(check.publicTests));
  }
  return reasons;
}

/**
 * The `packages` map of an npm lockfile, or undefined when the file is absent
 * or unreadable. Only the fields the offline-install contract depends on are
 * read.
 */
export function readLockfile(file: string): Record<string, LockedPackage> | undefined {
  if (!existsSync(file)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const packages = (parsed as { packages?: unknown }).packages;
  if (typeof packages !== "object" || packages === null) return undefined;
  return packages as Record<string, LockedPackage>;
}

/** Package name a lockfile `packages` key installs — the path's last `node_modules/` segment. */
function packageName(key: string): string {
  return key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
}

/** Lockfile keys of every ancestor `node_modules/` directory on an install path. */
function ancestorPaths(key: string): string[] {
  const ancestors: string[] = [];
  for (let index = key.indexOf("/node_modules/"); index !== -1; index = key.indexOf("/node_modules/", index + 1)) {
    ancestors.push(key.slice(0, index));
  }
  return ancestors;
}

/** npm's `os`/`cpu`/`libc` semantics: absent list allows, `!` entries deny, positives require membership. */
function listAllows(list: unknown, value: string): boolean {
  if (!Array.isArray(list) || list.length === 0) return true;
  let sawPositive = false;
  let allowed = false;
  for (const item of list) {
    if (typeof item !== "string") continue;
    if (item.startsWith("!")) {
      if (item.slice(1) === value) return false;
    } else {
      sawPositive = true;
      allowed = allowed || item === value;
    }
  }
  return !sawPositive || allowed;
}

function currentLibc(): string | undefined {
  if (process.platform !== "linux") return undefined;
  const report = process.report?.getReport?.() as
    | { header?: { glibcVersionRuntime?: unknown } }
    | undefined;
  return typeof report?.header?.glibcVersionRuntime === "string" ? "glibc" : "musl";
}

/** True when `npm ci` on this platform reliably installs the entry: nothing in its chain is optional or platform-skipped. */
function reliablyInstalled(key: string, root: Record<string, LockedPackage>): boolean {
  const entry = root[key];
  if (entry === undefined) return false;
  const libc = currentLibc();
  const installable = (locked: LockedPackage): boolean =>
    locked.optional !== true &&
    listAllows(locked.os, process.platform) &&
    listAllows(locked.cpu, process.arch) &&
    (libc === undefined || listAllows(locked.libc, libc));
  if (!installable(entry)) return false;
  for (const ancestor of ancestorPaths(key)) {
    const ancestorEntry = root[ancestor];
    if (ancestorEntry === undefined || !installable(ancestorEntry)) return false;
  }
  return true;
}

/**
 * Workspace packages the root lockfile does not pin identically.
 *
 * The gate installs each case workspace offline from the ambient npm cache,
 * which `npm ci` fills from the root lockfile alone. A workspace dependency the
 * root lockfile does not pin has no cached tarball, so the install can only
 * succeed by reaching the registry, which the gate must not do.
 *
 * Lockfile `packages` keys are install paths, not cache identities: npm can
 * nest the same package under several parents, so coverage is name + version
 * + integrity against any root entry, not the workspace's exact path key.
 * Entries npm may skip — an `optional` package or one gated off this platform
 * by `os`/`cpu`/`libc`, at the entry itself or anywhere up its install chain —
 * are not reliable cache evidence, so they do not count as coverage either.
 */
export function uncoveredPackages(
  workspace: Record<string, LockedPackage>,
  root: Record<string, LockedPackage>,
): string[] {
  const rootByName = new Map<string, LockedPackage[]>();
  for (const [key, entry] of Object.entries(root)) {
    if (!key.startsWith("node_modules/") || !reliablyInstalled(key, root)) continue;
    const name = packageName(key);
    const list = rootByName.get(name);
    if (list === undefined) {
      rootByName.set(name, [entry]);
    } else {
      list.push(entry);
    }
  }
  const missing: string[] = [];
  for (const [key, entry] of Object.entries(workspace)) {
    if (!key.startsWith("node_modules/")) continue;
    const covered = (rootByName.get(packageName(key)) ?? []).some(
      (rootEntry) =>
        rootEntry.version === entry.version &&
        (entry.integrity === undefined || rootEntry.integrity === entry.integrity),
    );
    if (!covered) {
      missing.push(`${packageName(key)}@${String(entry.version ?? "unknown")}`);
    }
  }
  return missing;
}

/** Why a case workspace cannot install offline, as messages an operator can act on. */
export function workspaceDependencyProblems(
  slug: string,
  workspacePath: string,
  root: string,
): string[] {
  const workspace = readLockfile(path.join(workspacePath, "package-lock.json"));
  if (workspace === undefined) {
    return [
      `cases/${slug}/workspace has no readable package-lock.json: commit one ("npm install --package-lock-only" in the workspace) so the offline install resolves without asking the registry for package metadata`,
    ];
  }
  const rootLock = readLockfile(path.join(root, "package-lock.json"));
  if (rootLock === undefined) return [];
  return uncoveredPackages(workspace, rootLock).map(
    (spec) =>
      `${spec} is not pinned by the root lockfile: declare it in the root package.json so "npm ci" caches its tarball`,
  );
}

export function runWorkspaceCheck(slug: string, root: string = repoRoot()): WorkspaceCheck {
  const manifest = loadCase(slug, root);
  const workspacePath = path.join(caseDir(slug, root), manifest.workspaceDir);
  const dependencyProblems = workspaceDependencyProblems(slug, workspacePath, root);
  if (dependencyProblems.length > 0) {
    return { slug, findings: [], dependencyProblems };
  }

  const prepared = prepareCase(slug, { root, cacheDir: null });

  try {
    let publicTests: RunResult | undefined;
    if (prepared.install.ok && prepared.findings.length === 0) {
      const [command, ...commandArgs] = manifest.publicTestCmd;
      if (command !== undefined) {
        publicTests = run(command, commandArgs, { cwd: prepared.repoDir });
      }
    }
    return {
      slug,
      findings: prepared.findings,
      dependencyProblems,
      install: prepared.install,
      publicTests,
    };
  } finally {
    rmSync(prepared.outDir, { recursive: true, force: true });
  }
}
