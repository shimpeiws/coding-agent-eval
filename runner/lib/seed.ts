import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { run } from "../../scripts/lib/exec.js";
import { scanWorkspace, type IsolationFinding } from "../../scripts/lib/isolation.js";

export interface SeedOptions {
  /**
   * Extra files to write into the seed before the initial commit, relative to
   * the seed root. These are runner-supplied agent-visible files (for example
   * an `.npmrc` that pins an offline dependency cache) and land inside the
   * seeded cell workspace like any tracked file.
   */
  extraFiles?: Record<string, string>;
}

export interface BuiltSeed {
  /** Absolute path of the standalone Git repository handed to `--seed-repo`. */
  seedDir: string;
  /** HEAD commit of the seed repository. */
  head: string;
  /** Sorted list of tracked paths in the seed. */
  trackedPaths: string[];
  /** Sorted `path:digest:mode` manifest of the seed's tracked files. */
  manifest: string[];
  /** Findings from the workspace-isolation scan over the seed tree. */
  findings: IsolationFinding[];
}

/**
 * Directory and file names never copied into a seed: install/build residue
 * and other host-generated trees. Applies at every depth.
 */
const EXCLUDED_ENTRIES = new Set(["node_modules", "dist", "out", "coverage"]);

/**
 * Dotfiles allowed into a seed when the case workspace ships them. Every
 * other dotfile (.env, .DS_Store, .git, tool caches, local config) stays out:
 * the seed carries only deliberate agent-visible content, not whatever
 * residue a host checkout happened to contain.
 */
const ALLOWED_DOTFILES = new Set([
  ".gitignore",
  ".gitattributes",
  ".npmrc",
  ".editorconfig",
  ".node-version",
  ".nvmrc",
]);

function seedEntryAllowed(name: string): boolean {
  if (EXCLUDED_ENTRIES.has(name)) return false;
  if (name.startsWith(".")) return ALLOWED_DOTFILES.has(name);
  return true;
}

/**
 * Path-level form of `seedEntryAllowed` — true when every component of the
 * relative path would be allowed into a seed. The submission contract reuses
 * this: content that could never enter a seed (install/build residue,
 * non-allowlisted dotfiles) is never part of a reconstructed submission
 * either, so in-cell `node_modules`/`dist` output cannot freeze into a
 * graded tree (#38 review).
 */
export function seedPathAllowed(rel: string): boolean {
  return rel.split("/").every((component) => seedEntryAllowed(component));
}

/**
 * Copies the agent-visible subset of `source` into `target` using the seed
 * filter. This is the single definition of "what belongs in a seed" — the
 * expected submission tree is composed with the same function so the two
 * cannot drift and report a spurious difference for excluded residue.
 */
export function copySeedTree(source: string, target: string): void {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(source)) {
    if (!seedEntryAllowed(entry)) continue;
    const from = path.join(source, entry);
    const to = path.join(target, entry);
    const stats = lstatSync(from);
    if (stats.isDirectory()) {
      copySeedTree(from, to);
    } else if (stats.isFile()) {
      // Regular files only: symlinks and special files are never part of the
      // agent-visible seed (yuurei's git-tracked-files policy excludes them
      // too, and a resolved link could pull bytes from outside the tree).
      cpSync(from, to);
    }
  }
}

function git(seedDir: string, args: readonly string[]): string {
  const result = run("git", ["-C", seedDir, ...args], {
    env: { GIT_CONFIG_NOSYSTEM: "1" },
  });
  if (!result.ok) {
    throw new Error(`git ${args.join(" ")} failed in ${seedDir}: ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

/**
 * Builds a standalone Git repository holding exactly the agent-visible
 * tracked regular files of a prepared workspace. The seed is a fresh `git
 * init` — the eval checkout's own history is never part of it, and files the
 * host-side install created (`node_modules/`, `dist/`) are left out.
 *
 * Yuurei's `--seed-repo` requires a clean repository whose tracked state
 * matches HEAD; this returns after the initial commit so the contract holds.
 */
export function buildSeedRepo(workspaceDir: string, seedDir: string, options: SeedOptions = {}): BuiltSeed {
  rmSync(seedDir, { recursive: true, force: true });
  copySeedTree(workspaceDir, seedDir);

  for (const [rel, content] of Object.entries(options.extraFiles ?? {})) {
    const target = path.join(seedDir, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }

  git(seedDir, ["init", "-b", "main"]);
  git(seedDir, ["add", "-A"]);
  git(seedDir, [
    "-c",
    "user.name=eval-runner",
    "-c",
    "user.email=eval-runner@localhost",
    "commit",
    "-m",
    "Seed agent-visible workspace",
    "--no-gpg-sign",
  ]);

  const head = git(seedDir, ["rev-parse", "HEAD"]);
  const trackedPaths = git(seedDir, ["ls-files"]).split("\n").filter((line) => line.length > 0);
  // `ls-tree` emits `<mode> blob <sha>\t<path>` — re-keyed to
  // `path:digest:mode` so the manifest binds contents and modes, not just
  // names (#38 review).
  const manifest = git(seedDir, ["ls-tree", "-r", "HEAD"])
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const tab = line.indexOf("\t");
      const [meta, filePath] = [line.slice(0, tab), line.slice(tab + 1)];
      const [mode, , digest] = meta.split(" ");
      return `${filePath}:${digest}:${mode}`;
    })
    .sort();
  const findings = scanWorkspace(seedDir);

  return { seedDir, head, trackedPaths, manifest, findings };
}
