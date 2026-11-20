import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function repoRoot(): string {
  return path.resolve(HERE, "..", "..", "..");
}

export function casesDir(root: string = repoRoot()): string {
  return path.join(root, "cases");
}

export function caseDir(slug: string, root: string = repoRoot()): string {
  return path.join(casesDir(root), slug);
}

export function scratchDir(root: string = repoRoot()): string {
  return path.join(root, "scratch");
}

export function outDir(root: string = repoRoot()): string {
  return path.join(root, "out");
}

export function cacheDir(root: string = repoRoot()): string {
  return path.join(root, ".eval-cache", "npm");
}

export function timestamp(now: Date = new Date()): string {
  return now.toISOString().replace(/[-:.]/g, "");
}
