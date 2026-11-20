import {
  attributionOf,
  isCredentialLine,
  PatchSyntaxError,
  type CaptureReport,
  type CapturedWrite,
  type FileVerdict,
  type PatchPolicy,
  type VerifyReport,
} from "./model.js";
import type { CaptureStore } from "./ports.js";

interface ParsedSection {
  readonly path: string;
  readonly kind: "modify" | "create" | "delete" | "rename";
  readonly added: readonly string[];
}

function fail(at: number, detail: string): PatchSyntaxError {
  return new PatchSyntaxError(`line ${at}: ${detail}`);
}

/** Split input into lines, honoring the single optional trailing newline. */
function splitLines(patchText: string): string[] {
  const lines = patchText.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * First pass: walk the whole patch once and record, for every file section,
 * the line range it occupies. A `diff --git` line opens a section only when
 * the previous section's last hunk has spent its declared counts — inside a
 * budget, every line is content and this pass never looks at its text.
 */
function sectionRanges(lines: readonly string[]): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = i;
    if (!/^diff --git a\/\S+ b\/\S+$/.test(lines[i]!)) {
      throw fail(i + 1, `expected a 'diff --git' file header, found ${JSON.stringify(lines[i])}`);
    }
    i += 1;
    let sawMarkers = false;
    let sawRenameFrom = false;
    let sawRenameTo = false;
    while (i < lines.length && !lines[i]!.startsWith("diff --git ")) {
      const line = lines[i]!;
      if (!sawMarkers && /^(index |old mode |new mode |new file mode |deleted file mode |similarity index |dissimilarity index |copy from |copy to |rename from |rename to )/.test(line)) {
        sawRenameFrom = sawRenameFrom || line.startsWith("rename from ");
        sawRenameTo = sawRenameTo || line.startsWith("rename to ");
        i += 1;
        continue;
      }
      if (line.startsWith("--- ")) {
        if (sawMarkers) {
          throw fail(i + 1, "a second '---' line inside one file section");
        }
        sawMarkers = true;
        i += 1;
        if (i >= lines.length || !lines[i]!.startsWith("+++ ")) {
          throw fail(i + 1, `expected a '+++' line, found ${JSON.stringify(lines[i])}`);
        }
        i += 1;
        continue;
      }
      if (line.startsWith("@@ ")) {
        if (!sawMarkers) {
          throw fail(i + 1, "a hunk appears before the '---'/'+++' lines");
        }
        const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (hunk === null) {
          throw fail(i + 1, `malformed hunk header ${JSON.stringify(line)}`);
        }
        let needOld = hunk[2] === undefined ? 1 : Number(hunk[2]);
        let needNew = hunk[4] === undefined ? 1 : Number(hunk[4]);
        i += 1;
        while (needOld > 0 || needNew > 0) {
          if (i >= lines.length) {
            throw fail(i + 1, "hunk counts are not satisfied before end of input");
          }
          const content = lines[i]!;
          const prefix = content[0];
          if (prefix === " ") {
            needOld -= 1;
            needNew -= 1;
          } else if (prefix === "+") {
            needNew -= 1;
          } else if (prefix === "-") {
            needOld -= 1;
          } else if (prefix !== "\\") {
            throw fail(i + 1, `invalid hunk line ${JSON.stringify(content)}`);
          }
          if (needOld < 0 || needNew < 0) {
            throw fail(i + 1, "hunk line exceeds the declared counts");
          }
          i += 1;
        }
        while (i < lines.length && lines[i]!.startsWith("\\")) {
          i += 1;
        }
        continue;
      }
      throw fail(i + 1, `unexpected line inside a file section: ${JSON.stringify(line)}`);
    }
    if (!sawMarkers && !(sawRenameFrom && sawRenameTo)) {
      throw fail(i, "a metadata-only section requires both 'rename from' and 'rename to'");
    }
    ranges.push({ start, end: i });
  }
  return ranges;
}

/**
 * Second pass: re-read one section's lines and extract its paths, kind, and
 * added content. Structure decisions were already validated by the first
 * pass; this pass only resolves meaning.
 */
function readSection(lines: readonly string[], start: number, end: number): ParsedSection {
  const header = /^diff --git a\/(\S+) b\/(\S+)$/.exec(lines[start]!)!;
  const oldPath = header[1]!;
  const newPath = header[2]!;
  let sawRenameFrom = false;
  let sawRenameTo = false;
  let create = false;
  let del = false;
  let sawHunk = false;
  const added: string[] = [];
  let i = start + 1;
  while (i < end) {
    const line = lines[i]!;
    if (line.startsWith("rename from ")) {
      sawRenameFrom = true;
      i += 1;
      continue;
    }
    if (line.startsWith("rename to ")) {
      sawRenameTo = true;
      i += 1;
      continue;
    }
    if (line.startsWith("--- ")) {
      const oldMarker = /^--- (?:a\/(\S+)|\/dev\/null)$/.exec(line);
      const newMarker = /^\+\+\+ (?:b\/(\S+)|\/dev\/null)$/.exec(lines[i + 1] ?? "");
      if (oldMarker === null || newMarker === null) {
        throw fail(i + 1, "malformed '---' or '+++' marker line");
      }
      create = line === "--- /dev/null";
      del = lines[i + 1] === "+++ /dev/null";
      if (create && del) {
        throw fail(i + 1, "a section cannot have /dev/null on both sides");
      }
      if (!create && oldMarker[1] !== oldPath) {
        throw fail(i + 1, `the '---' path disagrees with 'diff --git' a/${oldPath}`);
      }
      if (!del && newMarker[1] !== newPath) {
        throw fail(i + 2, `the '+++' path disagrees with 'diff --git' b/${newPath}`);
      }
      i += 2;
      continue;
    }
    if (line.startsWith("@@ ")) {
      sawHunk = true;
      i += 1;
      while (i < end && !lines[i]!.startsWith("@@ ")) {
        const content = lines[i]!;
        if (content.startsWith("+")) {
          added.push(content.slice(1));
        }
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  const rename = sawRenameFrom && sawRenameTo;
  if (!rename && !sawHunk) {
    throw fail(start + 1, `section for ${newPath} has no hunks`);
  }
  if (rename && !sawHunk) {
    return { path: newPath, kind: "rename", added };
  }
  const kind = create ? "create" : del ? "delete" : rename ? "rename" : "modify";
  return { path: del ? oldPath : newPath, kind, added };
}

function parse(patchText: string): ParsedSection[] {
  const lines = splitLines(patchText);
  if (lines.length === 0 || lines.every((line) => line.trim() === "")) {
    throw new PatchSyntaxError("empty patch input");
  }
  const ranges = sectionRanges(lines);
  return ranges.map((range) => readSection(lines, range.start, range.end));
}

function verdictsFor(sections: readonly ParsedSection[], policy: PatchPolicy): FileVerdict[] {
  return sections.map((section) => {
    const attribution = attributionOf(section.path, policy);
    const refused =
      attribution === "production" && section.added.some(isCredentialLine);
    return {
      path: section.path,
      kind: section.kind,
      attribution,
      accepted: !refused,
      ...(refused ? { reason: "production-credential" } : {}),
    };
  });
}

export function verifyPatch(patchText: string, policy: PatchPolicy): VerifyReport {
  const files = verdictsFor(parse(patchText), policy);
  return { accepted: files.every((verdict) => verdict.accepted), files };
}

export function capturePatch(
  patchText: string,
  policy: PatchPolicy,
  store: CaptureStore,
): CaptureReport {
  const sections = parse(patchText);
  const files = verdictsFor(sections, policy);
  const accepted = files.every((verdict) => verdict.accepted);
  const writes: CapturedWrite[] = [];
  if (accepted) {
    for (let index = 0; index < sections.length; index += 1) {
      const section = sections[index]!;
      const write: CapturedWrite = {
        path: section.path,
        kind: section.kind,
        attribution: files[index]!.attribution,
        added: [...section.added],
      };
      writes.push(write);
      store.put(write);
    }
  }
  return { accepted, files, writes };
}
