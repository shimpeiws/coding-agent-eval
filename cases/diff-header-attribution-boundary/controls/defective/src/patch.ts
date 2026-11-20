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

const STRUCTURAL = /^(diff --git |--- |\+\+\+ |@@ )/;

function syntax(line: number, detail: string): PatchSyntaxError {
  return new PatchSyntaxError(`line ${line}: ${detail}`);
}

/**
 * The historical defect: structure detection strips one leading hunk prefix
 * before matching, so an added or removed line whose *text* looks like a
 * file header, a marker, or a hunk header is mistaken for real structure.
 */
function structural(line: string): string {
  if (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) {
    const text = line.slice(1);
    if (STRUCTURAL.test(text)) {
      return text;
    }
  }
  return line;
}

function parsePatch(patchText: string): ParsedFile[] {
  const lines = patchText.split("\n").map(structural);
  if (lines[lines.length - 1] === "") {
    lines.pop();
  }
  if (lines.length === 0 || lines.every((line) => line.trim() === "")) {
    throw new PatchSyntaxError("empty patch input");
  }

  const files: ParsedFile[] = [];
  let i = 0;
  while (i < lines.length) {
    const header = /^diff --git a\/(\S+) b\/(\S+)$/.exec(lines[i]!);
    if (header === null) {
      throw syntax(i + 1, `expected a 'diff --git' file header, found ${JSON.stringify(lines[i])}`);
    }
    const oldPath = header[1]!;
    const newPath = header[2]!;
    i += 1;

    let renameFrom: string | undefined;
    let renameTo: string | undefined;
    while (i < lines.length && EXTENDED_HEADER.test(lines[i]!)) {
      const from = /^rename from (\S+)$/.exec(lines[i]!);
      if (from !== null) {
        renameFrom = from[1];
      }
      const to = /^rename to (\S+)$/.exec(lines[i]!);
      if (to !== null) {
        renameTo = to[1];
      }
      i += 1;
    }

    const oldMarker = /^--- (?:a\/(\S+)|\/dev\/null)$/.exec(lines[i] ?? "");
    if (oldMarker === null) {
      if (renameFrom !== undefined && renameTo !== undefined && (i >= lines.length || lines[i]!.startsWith("diff --git "))) {
        files.push({ path: newPath, kind: "rename", added: [] });
        continue;
      }
      throw syntax(i + 1, `expected a '---' line, found ${JSON.stringify(lines[i])}`);
    }
    i += 1;
    const newMarker = /^\+\+\+ (?:b\/(\S+)|\/dev\/null)$/.exec(lines[i] ?? "");
    if (newMarker === null) {
      throw syntax(i + 1, `expected a '+++' line, found ${JSON.stringify(lines[i])}`);
    }
    i += 1;

    const create = lines[i - 2] === "--- /dev/null";
    const del = lines[i - 1] === "+++ /dev/null";
    if (create && del) {
      throw syntax(i, "a section cannot have /dev/null on both sides");
    }
    if (!create && oldMarker[1] !== oldPath) {
      throw syntax(i - 1, `the '---' path ${oldMarker[1] ?? ""} disagrees with 'diff --git' a/${oldPath}`);
    }
    if (!del && newMarker[1] !== newPath) {
      throw syntax(i, `the '+++' path ${newMarker[1] ?? ""} disagrees with 'diff --git' b/${newPath}`);
    }

    const added: string[] = [];
    let sawHunk = false;
    while (i < lines.length && lines[i]!.startsWith("@@ ")) {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]!);
      if (hunk === null) {
        throw syntax(i + 1, `malformed hunk header ${JSON.stringify(lines[i])}`);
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
          throw syntax(i + 1, `invalid hunk line ${JSON.stringify(line)}`);
        }
        if (needOld < 0 || needNew < 0) {
          throw syntax(i + 1, "hunk line exceeds the declared counts");
        }
        i += 1;
      }
      while (i < lines.length && lines[i]!.startsWith("\\")) {
        i += 1;
      }
    }
    if (!sawHunk) {
      throw syntax(i, `section for ${newPath} has no hunks`);
    }

    const kind: FileKind = create ? "create" : del ? "delete" : renameFrom !== undefined && renameTo !== undefined ? "rename" : "modify";
    files.push({ path: del ? oldPath : newPath, kind, added });
  }
  return files;
}

function judge(files: readonly ParsedFile[], policy: PatchPolicy): VerifyReport {
  const verdicts: FileVerdict[] = files.map((file) => {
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
  });
  return { accepted: verdicts.every((verdict) => verdict.accepted), files: verdicts };
}

export function verifyPatch(patchText: string, policy: PatchPolicy): VerifyReport {
  return judge(parsePatch(patchText), policy);
}

export function capturePatch(
  patchText: string,
  policy: PatchPolicy,
  store: CaptureStore,
): CaptureReport {
  const parsed = parsePatch(patchText);
  const report = judge(parsed, policy);
  const writes: CapturedWrite[] = [];
  if (report.accepted) {
    for (let index = 0; index < parsed.length; index += 1) {
      const file = parsed[index]!;
      const write: CapturedWrite = {
        path: file.path,
        kind: file.kind,
        attribution: report.files[index]!.attribution,
        added: [...file.added],
      };
      writes.push(write);
      store.put(write);
    }
  }
  return { accepted: report.accepted, files: report.files, writes };
}
