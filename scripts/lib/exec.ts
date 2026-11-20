import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  /**
   * Replaces `process.env` as the inherited environment. Pass a minimal map
   * when ambient variables (API keys, credentials) must not reach the child.
   * `env` entries still override it, and TZ/CI are always set.
   */
  baseEnv?: Record<string, string>;
  timeoutMs?: number;
}

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
  ok: boolean;
}

export function run(command: string, args: readonly string[], options: RunOptions = {}): RunResult {
  const result = spawnSync(command, [...args], {
    cwd: options.cwd,
    env: { ...(options.baseEnv ?? process.env), TZ: "UTC", CI: "1", ...options.env },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: options.timeoutMs ?? 300_000,
  });
  const stdout = typeof result.stdout === "string" ? result.stdout : "";
  const stderr = typeof result.stderr === "string" ? result.stderr : "";
  const status = typeof result.status === "number" ? result.status : 1;
  return { status, stdout, stderr, ok: status === 0 };
}

export function publish(result: RunResult): void {
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
}

export interface InstallOptions {
  cacheDir?: string;
  /** Bound for the npm child process; defaults to the shared run() timeout. */
  timeoutMs?: number;
}

const INSTALL_ARGS = ["--ignore-scripts", "--no-audit", "--no-fund"] as const;

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

const NON_REGISTRY_SCHEME = /(file:|link:|portal:|workspace:|git\+|git:|github:|gitlab:|bitbucket:|https?:)/i;
const LOCAL_PATH = /^(\.{1,2}\/|\/)/;
const HTTPS_URL = /^https:\/\//i;

function cacheEnv(options: InstallOptions): Record<string, string> {
  return options.cacheDir === undefined ? {} : { npm_config_cache: options.cacheDir };
}

function specSourceProblem(spec: string): boolean {
  if (NON_REGISTRY_SCHEME.test(spec)) return true;
  const alias = spec.startsWith("npm:") ? spec.slice(4) : spec;
  const at = alias.lastIndexOf("@");
  const inner = at > 0 ? alias.slice(at + 1) : alias;
  return NON_REGISTRY_SCHEME.test(inner) || LOCAL_PATH.test(inner);
}

function manifestProblems(cwd: string): string[] {
  let raw: string;
  try {
    raw = readFileSync(path.join(cwd, "package.json"), "utf8");
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return ["package.json is not valid JSON"];
  }
  if (typeof parsed !== "object" || parsed === null) return ["package.json must be an object"];
  const record = parsed as Record<string, unknown>;
  const problems: string[] = [];
  for (const field of DEPENDENCY_FIELDS) {
    const group = record[field];
    if (typeof group !== "object" || group === null) continue;
    for (const [name, spec] of Object.entries(group as Record<string, unknown>)) {
      if (typeof spec !== "string") {
        problems.push(`${field}.${name} must be a string`);
        continue;
      }
      if (specSourceProblem(spec)) {
        problems.push(`${field}.${name} uses a non-registry source "${spec}"`);
      }
    }
  }
  return problems;
}

function lockfileEntryProblems(label: string, entry: unknown): string[] {
  if (typeof entry !== "object" || entry === null) return [];
  const record = entry as Record<string, unknown>;
  const problems: string[] = [];
  if (record["link"] === true) {
    problems.push(`${label} links to a path outside the registry`);
  }
  const resolved = record["resolved"];
  if (typeof resolved === "string" && !HTTPS_URL.test(resolved)) {
    problems.push(`${label} resolves from "${resolved}"`);
  }
  const version = record["version"];
  if (typeof version === "string" && specSourceProblem(version)) {
    problems.push(`${label} version "${version}" is not a registry version`);
  }
  return problems;
}

export function lockfileProblems(cwd: string): string[] {
  let raw: string;
  try {
    raw = readFileSync(path.join(cwd, "package-lock.json"), "utf8");
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return ["package-lock.json is not valid JSON"];
  }
  if (typeof parsed !== "object" || parsed === null) return ["package-lock.json must be an object"];
  const record = parsed as Record<string, unknown>;
  const problems: string[] = [];
  for (const field of ["packages", "dependencies"] as const) {
    const group = record[field];
    if (typeof group !== "object" || group === null) continue;
    for (const [name, entry] of Object.entries(group as Record<string, unknown>)) {
      problems.push(...lockfileEntryProblems(`package-lock ${field}["${name}"]`, entry));
    }
  }
  return problems;
}

export function dependencyProblems(cwd: string): string[] {
  return [...manifestProblems(cwd), ...lockfileProblems(cwd)];
}

function manifestDeclaresDependencies(cwd: string): boolean {
  let raw: string;
  try {
    raw = readFileSync(path.join(cwd, "package.json"), "utf8");
  } catch {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null) return false;
  const record = parsed as Record<string, unknown>;
  return DEPENDENCY_FIELDS.some((field) => {
    const group = record[field];
    return typeof group === "object" && group !== null && Object.keys(group).length > 0;
  });
}

/**
 * Problems that prevent `npm install --offline` from resolving at all.
 *
 * Extends `dependencyProblems` with the lockfile requirement: an `npm
 * ci`-warmed cache holds tarballs but not registry packuments, so a manifest
 * that declares dependencies without a committed package-lock.json can only
 * fail with an opaque ENOTCACHED. Refusing here surfaces an actionable reason
 * instead.
 */
export function installProblems(cwd: string): string[] {
  const problems = dependencyProblems(cwd);
  if (manifestDeclaresDependencies(cwd) && !existsSync(path.join(cwd, "package-lock.json"))) {
    problems.push(
      'package-lock.json is missing: commit one ("npm install --package-lock-only") so the offline install resolves without asking the registry for package metadata',
    );
  }
  return problems;
}

function refuse(problems: readonly string[]): RunResult {
  return { status: 1, stdout: "", stderr: `refusing to install: ${problems.join("; ")}\n`, ok: false };
}

export function installOffline(cwd: string, options: InstallOptions = {}): RunResult {
  const problems = installProblems(cwd);
  if (problems.length > 0) return refuse(problems);
  return run("npm", ["install", "--offline", ...INSTALL_ARGS], {
    cwd,
    env: cacheEnv(options),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
}

export function install(cwd: string, options: InstallOptions = {}): RunResult {
  const problems = installProblems(cwd);
  if (problems.length > 0) return refuse(problems);
  const offline = installOffline(cwd, options);
  if (offline.ok) return offline;
  return run("npm", ["install", ...INSTALL_ARGS], { cwd, env: cacheEnv(options) });
}
