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

/**
 * The defect: malformed structure does not fail the parse. Any unexpected
 * line simply ends the patch, so a truncated or corrupt tail is silently
 * accepted and only the well-formed prefix is judged and captured.
 */
function parsePatch(patchText: string): ParsedFile[] {
  const lines = patchText.split("\n");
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
      break; // tolerant: stop at the first line that is not a file header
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
        files.push({ path: newPath, kind: "rename", added: [] });
        continue;
      }
      break; // tolerant: abandon the unfinished section
    }
    i += 1;
    const newMarker = /^\+\+\+ (?:b\/(\S+)|\/dev\/null)$/.exec(lines[i] ?? "");
    if (newMarker === null) {
      break;
    }
    i += 1;

    const create = lines[i - 2] === "--- /dev/null";
    const del = lines[i - 1] === "+++ /dev/null";
    if (create && del) {
      break;
    }
    if (!create && oldMarker[1] !== oldPath) {
      break;
    }
    if (!del && newMarker[1] !== newPath) {
      break;
    }

    const added: string[] = [];
    let sawHunk = false;
    while (i < lines.length && lines[i]!.startsWith("@@ ")) {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]!);
      if (hunk === null) {
        break;
      }
      sawHunk = true;
      let needOld = hunk[2] === undefined ? 1 : Number(hunk[2]);
      let needNew = hunk[4] === undefined ? 1 : Number(hunk[4]);
      i += 1;
      while (needOld > 0 || needNew > 0) {
        if (i >= lines.length) {
          needOld = 0;
          needNew = 0;
          break;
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
          needOld = 0;
          needNew = 0;
          i = lines.length; // tolerant: stop the whole parse on a bad hunk line
          break;
        }
        i += 1;
      }
      while (i < lines.length && lines[i]!.startsWith("\\")) {
        i += 1;
      }
      if (i >= lines.length) {
        break;
      }
    }
    if (!sawHunk) {
      break;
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
