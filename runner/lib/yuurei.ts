import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { run, type RunResult } from "../../scripts/lib/exec.js";

export interface YuureiProfileSpec {
  name: string;
  runtime: "claude-code" | "codex" | "opencode";
  /**
   * Files written under the profile's `config/` directory, materialized
   * by yuurei into the cell's runtime config root (e.g. CODEX_HOME).
   * Relative paths inside the tree only — the caller owns the content.
   */
  configFiles?: Record<string, string>;
}

export interface YuureiRunSpec {
  name: string;
  profile: string;
  /** Task file name under .yuurei/tasks/ (without extension). */
  task: string;
  /** Requested model recorded in the run definition (`model` field). */
  model?: string;
  timeout?: number;
  isolation?: "level0" | "level1";
}

/**
 * Writes a minimal `.yuurei/` project: `yuurei.yaml`, one `profile.yaml` +
 * `config/` per profile, and the task files. Mirrors the shape
 * `yuurei init` scaffolds so the contract stays the public one.
 */
export function scaffoldYuureiProject(options: {
  projectDir: string;
  profiles: YuureiProfileSpec[];
  tasks: Record<string, string>;
  runs: YuureiRunSpec[];
}): void {
  const { projectDir } = options;
  const yuureiDir = path.join(projectDir, ".yuurei");

  const profileLines: string[] = ["profiles:"];
  for (const profile of options.profiles) {
    profileLines.push(`  ${profile.name}:`, `    runtime: ${profile.runtime}`, `    source: ./profiles/${profile.name}`);
  }
  const runLines: string[] = ["runs:"];
  for (const spec of options.runs) {
    runLines.push(`  ${spec.name}:`, `    profile: ${spec.profile}`, `    task: ./tasks/${spec.task}.md`);
    if (spec.model !== undefined) runLines.push(`    model: ${spec.model}`);
    if (spec.timeout !== undefined) runLines.push(`    timeout: ${spec.timeout}`);
    if (spec.isolation !== undefined) runLines.push(`    isolation: ${spec.isolation}`);
  }

  mkdirSync(yuureiDir, { recursive: true });
  writeFileSync(
    path.join(yuureiDir, "yuurei.yaml"),
    `${["version: 1", "", ...profileLines, "", ...runLines, ""].join("\n")}`,
  );

  for (const profile of options.profiles) {
    const dir = path.join(yuureiDir, "profiles", profile.name);
    mkdirSync(path.join(dir, "config"), { recursive: true });
    writeFileSync(
      path.join(dir, "profile.yaml"),
      `runtime: ${profile.runtime}\ndescription: fixture profile for the eval Yuurei spike.\n`,
    );
    const files = profile.configFiles ?? {};
    for (const [rel, content] of Object.entries(files)) {
      const target = path.join(dir, "config", rel);
      if (!target.startsWith(`${path.join(dir, "config")}${path.sep}`)) {
        throw new Error(`profile config path escapes the config dir: ${rel}`);
      }
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    if (Object.keys(files).length === 0) writeFileSync(path.join(dir, "config", ".gitkeep"), "");
  }

  const tasksDir = path.join(yuureiDir, "tasks");
  mkdirSync(tasksDir, { recursive: true });
  for (const [name, content] of Object.entries(options.tasks)) {
    writeFileSync(path.join(tasksDir, `${name}.md`), content);
  }
}

export interface YuureiRunOutcome {
  /** Process exit code of the `yuurei` wrapper itself (see trace for runtime status). */
  cliExit: number;
  stdout: string;
  stderr: string;
  /**
   * Every new run directory created under .yuurei/runs/ by this invocation —
   * usually zero or one, but a save-path failure could leave several.
   */
  createdRunIds: string[];
  /** Set only when exactly one run directory appeared. */
  runId?: string;
  runDir?: string;
}

export function listRunIds(runsDir: string): Set<string> {
  if (!existsSync(runsDir)) return new Set();
  return new Set(
    readdirSync(runsDir).filter((entry) => {
      try {
        return statSync(path.join(runsDir, entry)).isDirectory();
      } catch {
        return false;
      }
    }),
  );
}

/**
 * Invokes the public `yuurei` CLI inside `projectDir` with `extraPath`
 * prepended to PATH (the fixture runtime bin directory). The yuurei version
 * is resolved once by the caller and reported, so the run's provenance
 * (`yuurei --version` output) is part of the evidence.
 *
 * A run id is correlated by diffing `.yuurei/runs/` before and after — the
 * wrapper's completion line does not carry the run id (yuurei issue #191).
 */
export function invokeYuurei(
  projectDir: string,
  args: readonly string[],
  options: { extraPath?: string; env?: Record<string, string>; timeoutMs?: number } = {},
): YuureiRunOutcome {
  const runsDir = path.join(projectDir, ".yuurei", "runs");
  const before = listRunIds(runsDir);
  // Inherit only PATH and HOME: a maintainer's ambient credentials
  // (ANTHROPIC_API_KEY, OPENAI_API_KEY, ...) must never reach yuurei or the
  // adapter credential bridge into the cell. The only env a scenario may add
  // is `options.env` — the synthetic canary sets ANTHROPIC_API_KEY that way.
  const baseEnv: Record<string, string> = {
    PATH:
      options.extraPath !== undefined
        ? `${options.extraPath}${path.delimiter}${process.env["PATH"] ?? ""}`
        : (process.env["PATH"] ?? ""),
    ...(process.env["HOME"] !== undefined ? { HOME: process.env["HOME"] } : {}),
  };
  const result: RunResult = run("yuurei", args, {
    cwd: projectDir,
    baseEnv,
    env: { ...options.env },
    timeoutMs: options.timeoutMs ?? 600_000,
  });
  const created = [...listRunIds(runsDir)].filter((id) => !before.has(id));
  const runId = created.length === 1 ? created[0] : undefined;
  return {
    cliExit: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    createdRunIds: created,
    ...(runId !== undefined ? { runId, runDir: path.join(runsDir, runId) } : {}),
  };
}

export function readJsonFile<T>(file: string): T | undefined {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export function readTextFile(file: string): string | undefined {
  if (!existsSync(file)) return undefined;
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}
