import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { caseDir, outDir, repoRoot, scratchDir } from "./paths.js";
import { run } from "./exec.js";

export function removeByPrefix(dir: string, prefix: string): number {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    if (!entry.startsWith(prefix)) continue;
    rmSync(path.join(dir, entry), { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}

export interface ResetResult {
  slug: string;
  workspace: string;
  workspaceExists: boolean;
  removedScratch: number;
  removedOut: number;
  gitRestored: boolean;
  gitRestoreSkippedReason?: string;
}

export function resetCase(slug: string, root: string = repoRoot()): ResetResult {
  const workspace = path.join(caseDir(slug, root), "workspace");
  const removedScratch = removeByPrefix(scratchDir(root), `${slug}-`);
  const removedOut =
    removeByPrefix(outDir(root), `grade-${slug}-`) + removeByPrefix(outDir(root), `repro-${slug}-`);

  const base: ResetResult = {
    slug,
    workspace,
    workspaceExists: existsSync(workspace),
    removedScratch,
    removedOut,
    gitRestored: false,
  };

  if (!base.workspaceExists) {
    return { ...base, gitRestoreSkippedReason: "workspace directory does not exist" };
  }

  const tracked = run("git", ["ls-files", "--", "."], { cwd: workspace });
  const hasTrackedFiles = tracked.ok && tracked.stdout.trim().length > 0;
  if (!hasTrackedFiles) {
    return { ...base, gitRestoreSkippedReason: "workspace has no tracked files" };
  }

  const checkout = run("git", ["checkout", "--", "."], { cwd: workspace });
  const clean = run("git", ["clean", "-fdx"], { cwd: workspace });
  return { ...base, gitRestored: checkout.ok && clean.ok };
}
