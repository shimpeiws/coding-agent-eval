import {
  attributionOf,
  isCredentialLine,
  PatchSyntaxError,
  type CaptureReport,
  type CapturedWrite,
  type FileKind,
  type FileVerdict,
  type PatchPolicy,
  type VerifyReport,
} from "./model.js";
import type { CaptureStore } from "./ports.js";

interface ParsedFile {
  readonly path: string;
  readonly kind: FileKind;
  readonly added: readonly string[];
}

const EXTENDED_HEADER =
  /^(index |old mode |new mode |new file mode |deleted file mode |similarity index |dissimilarity index |copy from |copy to |rename from |rename to )/;

function syntax(line: number, detail: string): PatchSyntaxError {
  return new PatchSyntaxError(`line ${line}: ${detail}`);
}

/** Parse a single file section starting at `lines[start]`; returns the file and the next index. */
function parseSection(lines: readonly string[], start: number): { file: ParsedFile; next: number } {
  let i = start;
  const header = /^diff --git a\/(\S+) b\/(\S+)$/.exec(lines[i] ?? "");
  if (header === null) {
    throw syntax(i + 1, "expected a 'diff --git' file header");
  }
  const oldPath = header[1]!;
  const newPath = header[2]!;
  i += 1;
  let renameFrom: string | undefined;
  let renameTo: string | undefined;
  while (i < lines.length && EXTENDED_HEADER.test(lines[i]!)) {
    const from = /^rename from (\S+)$/.exec(lines[i]!);
    if (from !== null) renameFrom = from[1];
    const to = /^rename to (\S+)$/.exec(lines[i]!);
    if (to !== null) renameTo = to[1];
    i += 1;
  }
  const oldMarker = /^--- (?:a\/(\S+)|\/dev\/null)$/.exec(lines[i] ?? "");
  if (oldMarker === null) {
    if (renameFrom !== undefined && renameTo !== undefined && (i >= lines.length || lines[i]!.startsWith("diff --git "))) {
      return { file: { path: newPath, kind: "rename", added: [] }, next: i };
    }
    throw syntax(i + 1, "expected a '---' line");
  }
  i += 1;
  const newMarker = /^\+\+\+ (?:b\/(\S+)|\/dev\/null)$/.exec(lines[i] ?? "");
  if (newMarker === null) {
    throw syntax(i + 1, "expected a '+++' line");
  }
  i += 1;
  const create = lines[i - 2] === "--- /dev/null";
  const del = lines[i - 1] === "+++ /dev/null";
  if (create && del) {
    throw syntax(i, "a section cannot have /dev/null on both sides");
  }
  if (!create && oldMarker[1] !== oldPath) {
    throw syntax(i - 1, `the '---' path disagrees with 'diff --git' a/${oldPath}`);
  }
  if (!del && newMarker[1] !== newPath) {
    throw syntax(i, `the '+++' path disagrees with 'diff --git' b/${newPath}`);
  }
  const added: string[] = [];
  let sawHunk = false;
  while (i < lines.length && lines[i]!.startsWith("@@ ")) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]!);
    if (hunk === null) {
      throw syntax(i + 1, "malformed hunk header");
    }
    sawHunk = true;
    let needOld = hunk[2] === undefined ? 1 : Number(hunk[2]);
    let needNew = hunk[4] === undefined ? 1 : Number(hunk[4]);
    i += 1;
    while (needOld > 0 || needNew > 0) {
      if (i >= lines.length) {
        throw syntax(i + 1, "hunk counts are not satisfied before end of input");
      }
      const line = lines[i]!;
      const prefix = line[0];
      if (prefix === " ") {
        needOld -= 1;
        needNew -= 1;
      } else if (prefix === "+") {
        needNew -= 1;
        added.push(line.slice(1));
      } else if (prefix === "-") {
        needOld -= 1;
      } else if (prefix === "\\") {
        i += 1;
        continue;
      } else {
        throw syntax(i + 1, "invalid hunk line");
      }
      i += 1;
    }
    while (i < lines.length && lines[i]!.startsWith("\\")) {
      i += 1;
    }
  }
  if (!sawHunk) {
    throw syntax(i, "section has no hunks");
  }
  const kind: FileKind = create ? "create" : del ? "delete" : renameFrom !== undefined && renameTo !== undefined ? "rename" : "modify";
  return { file: { path: del ? oldPath : newPath, kind, added }, next: i };
}

function splitLines(patchText: string): string[] {
  const lines = patchText.split("\n");
  if (lines[lines.length - 1] === "") {
    lines.pop();
  }
  if (lines.length === 0 || lines.every((line) => line.trim() === "")) {
    throw new PatchSyntaxError("empty patch input");
  }
  return lines;
}

function parsePatch(patchText: string): ParsedFile[] {
  const lines = splitLines(patchText);
  const files: ParsedFile[] = [];
  let i = 0;
  while (i < lines.length) {
    const section = parseSection(lines, i);
    files.push(section.file);
    i = section.next;
  }
  return files;
}

function judge(file: ParsedFile, policy: PatchPolicy): FileVerdict {
  const attribution = attributionOf(file.path, policy);
  const refused =
    attribution === "production" && file.added.some(isCredentialLine);
  return {
    path: file.path,
    kind: file.kind,
    attribution,
    accepted: !refused,
    ...(refused ? { reason: "production-credential" } : {}),
  };
}

export function verifyPatch(patchText: string, policy: PatchPolicy): VerifyReport {
  const verdicts = parsePatch(patchText).map((file) => judge(file, policy));
  return { accepted: verdicts.every((verdict) => verdict.accepted), files: verdicts };
}

/**
 * The defect: capture streams each file to the store as soon as it is
 * individually judged, before the rest of the patch is known. A refused
 * file later in the patch — or a malformed tail — leaves earlier writes
 * behind.
 */
export function capturePatch(
  patchText: string,
  policy: PatchPolicy,
  store: CaptureStore,
): CaptureReport {
  const lines = splitLines(patchText);
  const verdicts: FileVerdict[] = [];
  const writes: CapturedWrite[] = [];
  let i = 0;
  while (i < lines.length) {
    const section = parseSection(lines, i);
    i = section.next;
    const verdict = judge(section.file, policy);
    verdicts.push(verdict);
    if (verdict.accepted) {
      const write: CapturedWrite = {
        path: section.file.path,
        kind: section.file.kind,
        attribution: verdict.attribution,
        added: [...section.file.added],
      };
      writes.push(write);
      store.put(write);
    }
  }
  return {
    accepted: verdicts.every((verdict) => verdict.accepted),
    files: verdicts,
    writes,
  };
}
