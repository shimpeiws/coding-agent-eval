import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { loadCase } from "./case-manifest.js";
import { run } from "./exec.js";
import { cacheDir, caseDir, repoRoot, scratchDir } from "./paths.js";

export type CacheSeedKind = "workspace" | "grader";

export interface CacheSeedEntry {
  slug: string;
  kind: CacheSeedKind;
  ok: boolean;
}

export interface CacheSeedResult {
  cache: string;
  entries: CacheSeedEntry[];
  ok: boolean;
}

export function seedCache(slugs: readonly string[], root: string = repoRoot()): CacheSeedResult {
  const cache = cacheDir(root);
  const stage = path.join(scratchDir(root), "cache-seed");
  mkdirSync(cache, { recursive: true });

  const entries: CacheSeedEntry[] = [];
  for (const slug of slugs) {
    const manifest = loadCase(slug, root);
    for (const kind of ["workspace", "grader"] as const) {
      const source = path.join(caseDir(slug, root), kind === "workspace" ? manifest.workspaceDir : manifest.graderDir);
      const target = path.join(stage, slug, kind);
      rmSync(target, { recursive: true, force: true });
      mkdirSync(target, { recursive: true });
      cpSync(path.join(source, "package.json"), path.join(target, "package.json"));
      const lockfile = path.join(source, "package-lock.json");
      if (existsSync(lockfile)) cpSync(lockfile, path.join(target, "package-lock.json"));
      const result = run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], {
        cwd: target,
        env: { npm_config_cache: cache },
      });
      entries.push({ slug, kind, ok: result.ok });
    }
  }

  rmSync(stage, { recursive: true, force: true });
  return { cache, entries, ok: entries.every((entry) => entry.ok) };
}
