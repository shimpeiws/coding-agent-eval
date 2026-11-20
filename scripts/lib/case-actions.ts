import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { installOffline, type RunResult } from "./exec.js";
import { loadCase } from "./case-manifest.js";
import { scanWorkspace, type IsolationFinding } from "./isolation.js";
import { cacheDir, caseDir, repoRoot, scratchDir, timestamp } from "./paths.js";

export interface PrepareOptions {
  root?: string;
  out?: string;
  /**
   * npm cache directory for the offline install. Omitted uses the sealed
   * `.eval-cache/npm`; pass `null` to use the ambient npm cache (`~/.npm`),
   * which a `npm ci`-warmed checkout already provides.
   */
  cacheDir?: string | null;
}

export function resolveInstallCache(root: string, options: PrepareOptions = {}): string | undefined {
  if (options.cacheDir === undefined) return cacheDir(root);
  return options.cacheDir ?? undefined;
}

export interface PreparedCase {
  slug: string;
  outDir: string;
  repoDir: string;
  taskPath: string;
  install: RunResult;
  findings: IsolationFinding[];
}

export function prepareCase(slug: string, options: PrepareOptions = {}): PreparedCase {
  const root = options.root ?? repoRoot();
  const manifest = loadCase(slug, root);
  const outDir = options.out ?? path.join(scratchDir(root), `${slug}-${timestamp()}`);
  const repoDir = path.join(outDir, "repo");
  const taskPath = path.join(outDir, "TASK.md");

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(path.join(caseDir(slug, root), manifest.workspaceDir), repoDir, { recursive: true });
  cpSync(path.join(caseDir(slug, root), "task.md"), taskPath);

  const findings = scanWorkspace(repoDir, { includeDependencyDirs: true });
  const installResult = installOffline(repoDir, { cacheDir: resolveInstallCache(root, options) });

  return { slug, outDir, repoDir, taskPath, install: installResult, findings };
}
