import { lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const DEPENDENCY_DIRS = new Set([".git", "node_modules"]);
const NAME_ONLY_DIRS = new Set(["dist", "out", "coverage"]);
const FORBIDDEN_DIRS = new Set(["grader", "controls", "provenance"]);
const FORBIDDEN_FILES = new Set(["provenance.md", "review.md", "case.json", "grader-result.json"]);
const FORBIDDEN_TEXT = [
  "F-018",
  "F-009",
  "reference solution",
  "negative control",
  "positive control",
];

export interface IsolationFinding {
  path: string;
  reason: string;
}

export interface ScanOptions {
  includeDependencyDirs?: boolean;
}

export function scanWorkspace(dir: string, options: ScanOptions = {}): IsolationFinding[] {
  const findings: IsolationFinding[] = [];
  scan(dir, "", findings, false, options.includeDependencyDirs === true);
  return findings;
}

function scan(
  dir: string,
  prefix: string,
  findings: IsolationFinding[],
  namesOnly: boolean,
  includeDependencyDirs: boolean,
): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    findings.push({ path: prefix === "" ? "." : prefix, reason: "directory could not be read" });
    return;
  }
  for (const entry of entries) {
    const rel = prefix === "" ? entry : `${prefix}/${entry}`;
    const full = path.join(dir, entry);
    const stats = lstatSync(full);
    if (stats.isSymbolicLink()) {
      if (!namesOnly) {
        findings.push({ path: rel, reason: "symbolic link is not allowed in a workspace" });
      }
      continue;
    }
    if (stats.isDirectory()) {
      if (DEPENDENCY_DIRS.has(entry) && !includeDependencyDirs) continue;
      if (FORBIDDEN_DIRS.has(entry)) {
        findings.push({ path: rel, reason: `forbidden directory "${entry}"` });
        continue;
      }
      scan(full, rel, findings, namesOnly || NAME_ONLY_DIRS.has(entry), includeDependencyDirs);
      continue;
    }
    if (FORBIDDEN_FILES.has(entry)) {
      findings.push({ path: rel, reason: `forbidden file "${entry}"` });
      continue;
    }
    if (namesOnly) continue;
    const marker = findMarker(full);
    if (marker !== undefined) {
      findings.push({ path: rel, reason: `contains private marker "${marker}"` });
    }
  }
}

function findMarker(file: string): string | undefined {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
  for (const marker of FORBIDDEN_TEXT) {
    if (text.includes(marker)) return marker;
  }
  return undefined;
}
