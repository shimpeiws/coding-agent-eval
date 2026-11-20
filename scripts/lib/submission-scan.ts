import { lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { scanWorkspace, type IsolationFinding } from "./isolation.js";

export interface SubmissionFinding {
  path: string;
  reason: string;
}

export interface SubmissionScanResult {
  findings: SubmissionFinding[];
  totalBytes: number;
  taskCount: number;
}

export const FORBIDDEN_DIRS = new Set(["node_modules", ".git"]);
export const FORBIDDEN_FILES = new Set(["provenance.md", "case.json", "review.md"]);
export const FORBIDDEN_FILE_SUFFIXES = [".pem", ".key", ".p12", ".pfx"];
const REQUIRED_TASK_DIRS = ["task", "grader", "controls"];
const ALLOWED_TASK_ENTRIES = new Set(["task", "grader", "controls", "evidence", "docs", "TASK.md"]);
const ZIP_SIZE_LIMIT_BYTES = 50 * 1024 * 1024;

interface ContentRule {
  pattern: RegExp;
  label: string;
}

const CONTENT_RULES: ContentRule[] = [
  { pattern: /sk-[A-Za-z0-9_-]{16,}/, label: "possible API key (sk-…)" },
  { pattern: /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}/, label: "possible GitHub token" },
  { pattern: /github_pat_[A-Za-z0-9_]{16,}/, label: "possible GitHub token" },
  { pattern: /AKIA[0-9A-Z]{16}/, label: "possible AWS access key" },
  { pattern: /xox[baprs]-[A-Za-z0-9-]{10,}/, label: "possible Slack token" },
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, label: "private key material" },
  { pattern: /Bearer [A-Za-z0-9._~+/=-]{20,}/, label: "possible bearer token" },
  { pattern: /\/(Users|home)\/[^\s"'`)\\]{1,64}/, label: "host path" },
  { pattern: /[A-Za-z]:\\Users\\/, label: "host path" },
];

export function scanSubmission(dir: string): SubmissionScanResult {
  const findings: SubmissionFinding[] = [];
  const totalBytes = scanTree(dir, "", findings);
  const taskCount = scanTasks(dir, findings);
  if (totalBytes > ZIP_SIZE_LIMIT_BYTES) {
    findings.push({
      path: ".",
      reason: `package tree is ${totalBytes} bytes, over the 50 MB ZIP limit`,
    });
  }
  return { findings, totalBytes, taskCount };
}

function scanTree(dir: string, prefix: string, findings: SubmissionFinding[]): number {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    findings.push({ path: prefix === "" ? "." : prefix, reason: "directory could not be read" });
    return 0;
  }
  let bytes = 0;
  for (const entry of entries) {
    const rel = prefix === "" ? entry : `${prefix}/${entry}`;
    const full = path.join(dir, entry);
    const stats = lstatSync(full);
    if (stats.isSymbolicLink()) {
      findings.push({ path: rel, reason: "symbolic link is not allowed in the package" });
      continue;
    }
    if (stats.isDirectory()) {
      if (FORBIDDEN_DIRS.has(entry)) {
        findings.push({
          path: rel,
          reason: `dependency directory "${entry}" is not shareable; document install steps instead`,
        });
        continue;
      }
      bytes += scanTree(full, rel, findings);
      continue;
    }
    bytes += statSync(full).size;
    if (FORBIDDEN_FILES.has(entry)) {
      findings.push({ path: rel, reason: `maintainer-only file "${entry}" must not be shared` });
      continue;
    }
    if (entry.endsWith(".log")) {
      findings.push({ path: rel, reason: "raw log file must not be shared" });
      continue;
    }
    if (entry === ".env" || (entry.startsWith(".env.") && entry !== ".env.example")) {
      findings.push({ path: rel, reason: "environment file must not be shared" });
      continue;
    }
    if (FORBIDDEN_FILE_SUFFIXES.some((suffix) => entry.endsWith(suffix))) {
      findings.push({ path: rel, reason: "key material file must not be shared" });
      continue;
    }
    const marker = findMarker(full);
    if (marker !== undefined) {
      findings.push({ path: rel, reason: marker });
    }
  }
  return bytes;
}

function findMarker(file: string): string | undefined {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return "file could not be read and cannot be screened";
  }
  return findContentMarker(text);
}

export function findContentMarker(text: string): string | undefined {
  if (text.includes("\x00")) {
    return "binary content cannot be screened for secrets";
  }
  for (const rule of CONTENT_RULES) {
    if (rule.pattern.test(text)) {
      return `contains ${rule.label}`;
    }
  }
  return undefined;
}

function scanTasks(dir: string, findings: SubmissionFinding[]): number {
  const tasksDir = path.join(dir, "tasks");
  let entries: string[];
  try {
    entries = readdirSync(tasksDir);
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    const full = path.join(tasksDir, entry);
    const rel = `tasks/${entry}`;
    let stats;
    try {
      stats = lstatSync(full);
    } catch {
      findings.push({ path: rel, reason: "task entry could not be read" });
      continue;
    }
    if (!stats.isDirectory()) continue;
    count += 1;
    for (const required of REQUIRED_TASK_DIRS) {
      if (!isRealDir(path.join(full, required))) {
        findings.push({ path: rel, reason: `task is missing required directory "${required}/"` });
      }
    }
    for (const child of readdirSync(full)) {
      if (!ALLOWED_TASK_ENTRIES.has(child)) {
        findings.push({
          path: `${rel}/${child}`,
          reason:
            "undeclared entry in task directory (allowed: task/, grader/, controls/, evidence/, docs/, TASK.md)",
        });
      }
    }
    const taskTree = path.join(full, "task");
    if (isRealDir(taskTree)) {
      for (const finding of scanWorkspace(taskTree)) {
        findings.push(remapFinding(finding, `${rel}/task`));
      }
    }
  }
  return count;
}

function remapFinding(finding: IsolationFinding, prefix: string): SubmissionFinding {
  const rel = finding.path === "." ? prefix : `${prefix}/${finding.path}`;
  return { path: rel, reason: `agent-visible tree: ${finding.reason}` };
}

function isRealDir(p: string): boolean {
  try {
    const stats = lstatSync(p);
    return stats.isDirectory() && !stats.isSymbolicLink();
  } catch {
    return false;
  }
}
