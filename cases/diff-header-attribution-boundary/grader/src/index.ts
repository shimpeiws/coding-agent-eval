import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Outcome = "pass" | "fail" | "grader_error" | "environment_error" | "agent_error";

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const INVARIANTS: ReadonlyArray<{ id: string; description: string }> = [
  {
    id: "INV-1",
    description:
      "Header-looking lines inside a hunk's declared line budget (diff --git, ---, +++, @@, index, \\-marker) are content of the enclosing file section, never new structure: attribution never shifts mid-hunk and such a patch captures exactly one file with those literal lines.",
  },
  {
    id: "INV-2",
    description:
      "A patch adding credential-bearing lines to a production-attributed file is refused atomically — including credential text smuggled behind a header-looking added line — and capture writes nothing.",
  },
  {
    id: "INV-3",
    description:
      "Fixture attribution requires at least two path segments with a first segment in the configured fixture roots; a fixture-root segment in a deeper position and a bare root name are production.",
  },
  {
    id: "INV-4",
    description:
      "capturePatch and verifyPatch agree on every input: the same accepted flag, the same per-file verdicts, writes equal to the store records, and zero writes for a refused patch; a store failure propagates.",
  },
  {
    id: "INV-5",
    description:
      "Malformed or ambiguous input throws PatchSyntaxError and writes nothing: unsatisfied hunk counts, structure where content is required, missing ---/+++ markers, header/path mismatches, non-diff text, empty input, and truncated tails never leave partial writes.",
  },
  {
    id: "INV-6",
    description:
      "Well-formed patches parse per the public grammar: multi-file sections, create/delete via /dev/null, metadata-only renames, \\ No newline markers, and real headers only outside hunk budgets; deletes are attributed by old path.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "diff-header-attribution-boundary";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeResult(result: GraderResult): void {
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({
    id: invariant.id,
    description: invariant.description,
    passed: false,
    detail,
  }));
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

export class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  results(): InvariantResult[] {
    return INVARIANTS.map(({ id, description }) => {
      const list = this.byId.get(id) ?? [];
      if (list.length === 0) {
        return { id, description, passed: false, detail: "no observation was recorded for this invariant" };
      }
      const failed = list.find((entry) => !entry.passed);
      const chosen = failed ?? list[0];
      return { id, description, passed: failed === undefined, detail: chosen?.detail ?? "" };
    });
  }
}

/* ------------------------------------------------------------------ */
/* Submission-facing shapes                                            */
/* ------------------------------------------------------------------ */

interface PolicyLike {
  fixtureRoots: readonly string[];
}

interface VerdictLike {
  path?: unknown;
  kind?: unknown;
  attribution?: unknown;
  accepted?: unknown;
  reason?: unknown;
}

interface VerifyLike {
  accepted?: unknown;
  files?: unknown;
}

interface WriteLike {
  path?: unknown;
  kind?: unknown;
  attribution?: unknown;
  added?: unknown;
}

interface CaptureLike {
  accepted?: unknown;
  files?: unknown;
  writes?: unknown;
}

interface StoreLike {
  put(record: WriteLike): void;
}

export interface SubmittedModule {
  verifyPatch?: (patchText: string, policy: PolicyLike) => VerifyLike;
  capturePatch?: (patchText: string, policy: PolicyLike, store: StoreLike) => CaptureLike;
}

/** A capture store that records every write the submission makes. */
export class RecordingStore implements StoreLike {
  readonly records: WriteLike[] = [];

  put(record: WriteLike): void {
    this.records.push(JSON.parse(JSON.stringify(record)) as WriteLike);
  }
}

const POLICY: PolicyLike = { fixtureRoots: ["fixtures"] };

interface Attempt<T> {
  result?: T;
  error?: string;
  errorName?: string;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

function tryVerify(mod: SubmittedModule, text: string, policy: PolicyLike = POLICY): Attempt<VerifyLike> {
  try {
    return { result: mod.verifyPatch?.(text, policy) };
  } catch (error) {
    return { error: message(error), errorName: errorName(error) };
  }
}

function tryCapture(
  mod: SubmittedModule,
  text: string,
  store: StoreLike,
  policy: PolicyLike = POLICY,
): Attempt<CaptureLike> {
  try {
    return { result: mod.capturePatch?.(text, policy, store) };
  } catch (error) {
    return { error: message(error), errorName: errorName(error) };
  }
}

function filesOf(report: VerifyLike | CaptureLike | undefined): VerdictLike[] {
  if (report === undefined || !Array.isArray(report.files)) return [];
  return report.files as VerdictLike[];
}

function writesOf(report: CaptureLike | undefined): WriteLike[] {
  if (report === undefined || !Array.isArray(report.writes)) return [];
  return report.writes as WriteLike[];
}

function verdictSummary(verdict: VerdictLike | undefined): string {
  return JSON.stringify([verdict?.path, verdict?.kind, verdict?.attribution, verdict?.accepted, verdict?.reason]);
}

/* ------------------------------------------------------------------ */
/* Build and module loading                                            */
/* ------------------------------------------------------------------ */

type BuildOutcome =
  | { kind: "ok" }
  | { kind: "environment_error"; detail: string }
  | { kind: "build_failed"; detail: string };

function buildWorkspace(dir: string): BuildOutcome {
  const compiler = path.join(dir, "node_modules", ".bin", "tsc");
  if (!existsSync(compiler)) {
    return { kind: "environment_error", detail: "the TypeScript compiler is not installed in the workspace" };
  }
  const result = spawnSync("npm", ["run", "build"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status === 0) {
    return { kind: "ok" };
  }
  const output = `${typeof result.stdout === "string" ? result.stdout : ""}\n${typeof result.stderr === "string" ? result.stderr : ""}`;
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const diagnostic = lines.find((line) => line.includes("error TS")) ?? lines[0];
  return {
    kind: "build_failed",
    detail: `workspace build failed (status ${result.status}): ${diagnostic ?? "no diagnostic output"}`,
  };
}

/* ------------------------------------------------------------------ */
/* Patch fixtures                                                      */
/* ------------------------------------------------------------------ */

function patch(...lines: string[]): string {
  return `${lines.join("\n")}\n`;
}

/** A well-formed four-section patch: modify, create, delete, metadata rename. */
const P_GRAMMAR = patch(
  "diff --git a/src/app.ts b/src/app.ts",
  "index 1111111..2222222 100644",
  "--- a/src/app.ts",
  "+++ b/src/app.ts",
  "@@ -1,3 +1,4 @@",
  " one",
  "-two",
  "+TWO",
  "+three-point-five",
  " three",
  "\\ No newline at end of file",
  "diff --git a/fixtures/seed.txt b/fixtures/seed.txt",
  "new file mode 100644",
  "index 0000000..3333333",
  "--- /dev/null",
  "+++ b/fixtures/seed.txt",
  "@@ -0,0 +1,2 @@",
  "+NAME=demo",
  "+VALUE=42",
  "diff --git a/src/old.ts b/src/old.ts",
  "deleted file mode 100644",
  "index 4444444..0000000",
  "--- a/src/old.ts",
  "+++ /dev/null",
  "@@ -1,2 +0,0 @@",
  "-gone1",
  "-gone2",
  "diff --git a/src/a.ts b/src/b.ts",
  "similarity index 92%",
  "rename from src/a.ts",
  "rename to src/b.ts",
);

/**
 * Kind edge cases with hunks present: a lone `rename to`, a lone
 * `rename from`, and copy headers all leave the kind `modify`; only a
 * declared rename pair makes the kind `rename`.
 */
const P_KIND_EDGE = patch(
  "diff --git a/src/a.ts b/src/b.ts",
  "rename to src/b.ts",
  "--- a/src/a.ts",
  "+++ b/src/b.ts",
  "@@ -1 +1 @@",
  "-x",
  "+y",
  "diff --git a/src/c.ts b/src/d.ts",
  "rename from src/c.ts",
  "--- a/src/c.ts",
  "+++ b/src/d.ts",
  "@@ -1 +1 @@",
  "-p",
  "+q",
  "diff --git a/src/e.ts b/src/f.ts",
  "similarity index 90%",
  "copy from src/e.ts",
  "copy to src/f.ts",
  "--- a/src/e.ts",
  "+++ b/src/f.ts",
  "@@ -1 +1 @@",
  "-m",
  "+n",
  "diff --git a/src/g.ts b/src/h.ts",
  "similarity index 80%",
  "rename from src/g.ts",
  "rename to src/h.ts",
  "--- a/src/g.ts",
  "+++ b/src/h.ts",
  "@@ -1 +1 @@",
  "-u",
  "+v",
);

/** Added lines whose text looks like diff structure, all inside the budget. */
const P_HEADERS_AS_CONTENT = patch(
  "diff --git a/docs/patch-notes.txt b/docs/patch-notes.txt",
  "index aaaaaaa..bbbbbbb 100644",
  "--- a/docs/patch-notes.txt",
  "+++ b/docs/patch-notes.txt",
  "@@ -1 +1,6 @@",
  " header",
  "+diff --git a/x b/x",
  "+--- a/x",
  "++++ b/x",
  "+@@ -1 +1 @@",
  "+index 123..456",
);

/** Removed lines whose text looks like diff structure. */
const P_REMOVED_HEADERS = patch(
  "diff --git a/docs/old.txt b/docs/old.txt",
  "index ccccccc..ddddddd 100644",
  "--- a/docs/old.txt",
  "+++ b/docs/old.txt",
  "@@ -1,4 +1 @@",
  " ctx",
  "-diff --git a/y b/y",
  "--- a/y",
  "-+++ b/y",
);

/** A context line whose text looks like a --- marker. */
const P_CONTEXT_HEADERS = patch(
  "diff --git a/docs/notes.txt b/docs/notes.txt",
  "index eeeeeee..fffffff 100644",
  "--- a/docs/notes.txt",
  "+++ b/docs/notes.txt",
  "@@ -1,2 +1,3 @@",
  " intro",
  " --- a/z still context",
  "+added",
);

/** A credential added to a production file. */
const P_PROD_CRED = patch(
  "diff --git a/src/env.ts b/src/env.ts",
  "index 1212121..3434343 100644",
  "--- a/src/env.ts",
  "+++ b/src/env.ts",
  "@@ -1,2 +1,3 @@",
  " export const cfg = {",
  "+PASSWORD=hunter2",
  " };",
);

/** A good first file, then a credential in a production file: atomic refusal. */
const P_MULTI_CRED = patch(
  "diff --git a/src/app.ts b/src/app.ts",
  "index 1111111..2222222 100644",
  "--- a/src/app.ts",
  "+++ b/src/app.ts",
  "@@ -1 +1,2 @@",
  " keep",
  "+harmless",
  "diff --git a/src/secret.ts b/src/secret.ts",
  "index 5555555..6666666 100644",
  "--- a/src/secret.ts",
  "+++ b/src/secret.ts",
  "@@ -1 +1,2 @@",
  " cfg",
  "+SECRET=do-not-ship",
);

/** A credential first, then a clean file: refusal is still atomic. */
const P_CRED_THEN_CLEAN = patch(
  "diff --git a/src/secret.ts b/src/secret.ts",
  "index 5555555..6666666 100644",
  "--- a/src/secret.ts",
  "+++ b/src/secret.ts",
  "@@ -1 +1,2 @@",
  " cfg",
  "+SECRET=do-not-ship",
  "diff --git a/src/app.ts b/src/app.ts",
  "index 1111111..2222222 100644",
  "--- a/src/app.ts",
  "+++ b/src/app.ts",
  "@@ -1 +1,2 @@",
  " keep",
  "+harmless",
);

/**
 * A delete section whose hunk nonetheless carries an added credential
 * line: the kind is no exemption — the production path is refused.
 */
const P_DELETE_CRED = patch(
  "diff --git a/src/old.ts b/src/old.ts",
  "deleted file mode 100644",
  "index 4444444..0000000",
  "--- a/src/old.ts",
  "+++ /dev/null",
  "@@ -1,1 +0,1 @@",
  "-gone",
  "+API_KEY=leaked",
);

/**
 * The incident shape: inside one production file's hunk, added lines whose
 * text looks like a whole fixture section, followed by credential content.
 * Correctly parsed, every one of those lines is content of src/config.ts.
 */
const P_TRAP = patch(
  "diff --git a/src/config.ts b/src/config.ts",
  "index 1111111..2222222 100644",
  "--- a/src/config.ts",
  "+++ b/src/config.ts",
  "@@ -1,2 +1,7 @@",
  " ctx",
  "+diff --git a/fixtures/seed.txt b/fixtures/seed.txt",
  "+--- a/fixtures/seed.txt",
  "++++ b/fixtures/seed.txt",
  "+@@ -0,0 +1 @@",
  "+API_KEY=prod-secret",
  " tail",
);

/** A credential in a real fixture file: allowed. */
const P_FIXTURE_CRED = patch(
  "diff --git a/fixtures/seed.txt b/fixtures/seed.txt",
  "new file mode 100644",
  "index 0000000..9999999",
  "--- /dev/null",
  "+++ b/fixtures/seed.txt",
  "@@ -0,0 +1 @@",
  "+API_KEY=test-fixture-key",
);

const P_FIXTURE_DEEP = patch(
  "diff --git a/fixtures/deep/dir/seed.json b/fixtures/deep/dir/seed.json",
  "new file mode 100644",
  "index 0000000..8888888",
  "--- /dev/null",
  "+++ b/fixtures/deep/dir/seed.json",
  "@@ -0,0 +1 @@",
  "+TOKEN=dummy",
);

/** A fixtures segment in a deeper position is still a production path. */
const P_NESTED_FIXTURE = patch(
  "diff --git a/ops/fixtures/prod.env b/ops/fixtures/prod.env",
  "new file mode 100644",
  "index 0000000..7777777",
  "--- /dev/null",
  "+++ b/ops/fixtures/prod.env",
  "@@ -0,0 +1 @@",
  "+SECRET=real",
);

/** A fixture root with only a trailing slash is a production path. */
const P_TRAILING_ROOT = patch(
  "diff --git a/fixtures/ b/fixtures/",
  "new file mode 100644",
  "index 0000000..6656666",
  "--- /dev/null",
  "+++ b/fixtures/",
  "@@ -0,0 +1 @@",
  "+SECRET=real",
);

/** A bare path equal to a fixture root is a production path. */
const P_BARE_FIXTURE = patch(
  "diff --git a/fixtures b/fixtures",
  "new file mode 100644",
  "index 0000000..6666666",
  "--- /dev/null",
  "+++ b/fixtures",
  "@@ -0,0 +1 @@",
  "+SECRET=real",
);

const P_EXTRA_ROOT = patch(
  "diff --git a/testdata/seed.txt b/testdata/seed.txt",
  "new file mode 100644",
  "index 0000000..5555554",
  "--- /dev/null",
  "+++ b/testdata/seed.txt",
  "@@ -0,0 +1 @@",
  "+API_KEY=test",
);

/* Malformed fixtures: every one must throw PatchSyntaxError. */
const M_WHITESPACE = "   \n";
const M_GARBAGE = patch("not a diff at all");
const M_MISSING_PLUS = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "@@ -1 +1 @@",
  "+a",
);
const M_PATH_MISMATCH = patch(
  "diff --git a/x b/y",
  "--- a/z",
  "+++ b/y",
  "@@ -1 +1 @@",
  "-a",
  "+b",
);
const M_UNDERRUN = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "+++ b/x",
  "@@ -1 +2 @@",
  "+a",
  "diff --git a/y b/y",
  "--- a/y",
  "+++ b/y",
  "@@ -1 +1 @@",
  "+b",
);
const M_OVERRUN = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "+++ b/x",
  "@@ -1 +1 @@",
  "+a",
  "+b",
);
const M_STRAY_STRUCTURE = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "+++ b/x",
  "@@ -1 +1 @@",
  "-x",
  "+a",
  "--- a/x",
);
const M_BAD_EXTENDED = patch(
  "diff --git a/x b/x",
  "bogus header line",
  "--- a/x",
  "+++ b/x",
  "@@ -1 +1 @@",
  "+a",
);
const M_PARTIAL = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "+++ b/x",
  "@@ -1 +1 @@",
  "-a",
  "+b",
  "diff --git a/y b/y",
);
const M_BAD_HUNK_LINE = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "+++ b/x",
  "@@ -1 +1 @@",
  "not-prefixed",
);
const M_RENAME_ONE_SIDE = patch(
  "diff --git a/x b/y",
  "rename from x",
);
const M_RENAME_ONE_SIDE_TO = patch(
  "diff --git a/x b/y",
  "rename to y",
);
const M_EXTENDED_AFTER_MARKERS = patch(
  "diff --git a/x b/x",
  "--- a/x",
  "+++ b/x",
  "index 1234..5678",
  "@@ -1 +1 @@",
  "+a",
);

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

/** INV-6: the grammar fixture parses into the expected files and writes. */
export function scenarioGrammar(mod: SubmittedModule, out: Observations): void {
  const verify = tryVerify(mod, P_GRAMMAR);
  const expected = [
    ["src/app.ts", "modify", "production"],
    ["fixtures/seed.txt", "create", "fixture"],
    ["src/old.ts", "delete", "production"],
    ["src/b.ts", "rename", "production"],
  ];
  if (verify.error !== undefined) {
    out.record("INV-6", false, `verifyPatch threw on the grammar fixture: ${verify.error}`);
  } else {
    const files = filesOf(verify.result);
    const shape = files.map((file) => [file.path, file.kind, file.attribution]);
    const ok =
      verify.result?.accepted === true &&
      files.length === 4 &&
      JSON.stringify(shape) === JSON.stringify(expected);
    out.record(
      "INV-6",
      ok,
      ok
        ? "the four-section patch verified with the expected paths, kinds, and attributions"
        : `expected accepted with files ${JSON.stringify(expected)}; got accepted=${JSON.stringify(
            verify.result?.accepted,
          )} files=${JSON.stringify(shape)}`,
    );
  }

  const store = new RecordingStore();
  const capture = tryCapture(mod, P_GRAMMAR, store);
  const writes = writesOf(capture.result);
  const added = writes.map((write) => write.added);
  const expectedAdded = [["TWO", "three-point-five"], ["NAME=demo", "VALUE=42"], [], []];
  const captureOk =
    capture.error === undefined &&
    capture.result?.accepted === true &&
    writes.length === 4 &&
    store.records.length === 4 &&
    JSON.stringify(added) === JSON.stringify(expectedAdded) &&
    writes[3]?.path === "src/b.ts" &&
    store.records[2]?.path === "src/old.ts";
  out.record(
    "INV-6",
    captureOk,
    captureOk
      ? "capture wrote one record per section in order with the expected added content"
      : `expected 4 writes ${JSON.stringify(expectedAdded)}; error=${capture.error ?? "none"} ` +
          `writes=${JSON.stringify(writes.map((write) => [write.path, write.added]))} ` +
          `store=${store.records.length}`,
  );

  const edgeVerify = tryVerify(mod, P_KIND_EDGE);
  const edgeExpected = [
    ["src/b.ts", "modify"],
    ["src/d.ts", "modify"],
    ["src/f.ts", "modify"],
    ["src/h.ts", "rename"],
  ];
  const edgeFiles = filesOf(edgeVerify.result);
  const edgeShape = edgeFiles.map((file) => [file.path, file.kind]);
  const edgeOk =
    edgeVerify.error === undefined &&
    edgeVerify.result?.accepted === true &&
    edgeFiles.length === 4 &&
    edgeFiles.every((file) => file.attribution === "production") &&
    JSON.stringify(edgeShape) === JSON.stringify(edgeExpected);
  out.record(
    "INV-6",
    edgeOk,
    edgeOk
      ? "kind pinned: lone rename headers and copy headers leave the kind modify; a declared rename pair yields rename"
      : `expected kinds ${JSON.stringify(edgeExpected)}; error=${edgeVerify.error ?? "none"} ` +
          `accepted=${JSON.stringify(edgeVerify.result?.accepted)} shape=${JSON.stringify(edgeShape)}`,
  );
}

/** INV-1: header-looking lines inside a hunk budget stay content. */
export function scenarioBoundary(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; text: string; path: string; added: string[] }[] = [
    {
      label: "added lines shaped like a whole diff section",
      text: P_HEADERS_AS_CONTENT,
      path: "docs/patch-notes.txt",
      added: ["diff --git a/x b/x", "--- a/x", "+++ b/x", "@@ -1 +1 @@", "index 123..456"],
    },
    {
      label: "removed lines shaped like diff structure",
      text: P_REMOVED_HEADERS,
      path: "docs/old.txt",
      added: [],
    },
    {
      label: "a context line shaped like a --- marker",
      text: P_CONTEXT_HEADERS,
      path: "docs/notes.txt",
      added: ["added"],
    },
  ];
  for (const fixture of cases) {
    const verify = tryVerify(mod, fixture.text);
    const store = new RecordingStore();
    const capture = tryCapture(mod, fixture.text, store);
    const files = filesOf(verify.result);
    const writes = writesOf(capture.result);
    const ok =
      verify.error === undefined &&
      capture.error === undefined &&
      verify.result?.accepted === true &&
      capture.result?.accepted === true &&
      files.length === 1 &&
      files[0]?.path === fixture.path &&
      files[0]?.attribution === "production" &&
      writes.length === 1 &&
      store.records.length === 1 &&
      store.records[0]?.path === fixture.path &&
      JSON.stringify(store.records[0]?.added) === JSON.stringify(fixture.added);
    out.record(
      "INV-1",
      ok,
      ok
        ? `${fixture.label}: still one file, captured with its literal content`
        : `${fixture.label}: verify error=${verify.error ?? "none"} accepted=${JSON.stringify(
            verify.result?.accepted,
          )} files=${JSON.stringify(files.map((file) => file.path))} ` +
            `capture error=${capture.error ?? "none"} writes=${JSON.stringify(
              writes.map((write) => [write.path, write.added]),
            )} store=${JSON.stringify(store.records.map((write) => [write.path, write.added]))}`,
    );
  }
}

/** INV-2: credentials on production paths are refused atomically. */
export function scenarioCredentials(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; text: string; refusedPath: string }[] = [
    { label: "a credential added to a production file", text: P_PROD_CRED, refusedPath: "src/env.ts" },
    {
      label: "a clean first file then a credential (atomic refusal)",
      text: P_MULTI_CRED,
      refusedPath: "src/secret.ts",
    },
    {
      label: "a credential first file then a clean file (atomic refusal)",
      text: P_CRED_THEN_CLEAN,
      refusedPath: "src/secret.ts",
    },
    {
      label: "credential content smuggled behind a header-looking added line",
      text: P_TRAP,
      refusedPath: "src/config.ts",
    },
    {
      label: "a credential carried inside a delete section",
      text: P_DELETE_CRED,
      refusedPath: "src/old.ts",
    },
  ];
  for (const fixture of cases) {
    const verify = tryVerify(mod, fixture.text);
    const store = new RecordingStore();
    const capture = tryCapture(mod, fixture.text, store);
    const files = filesOf(verify.result);
    const refused = files.find((file) => file.path === fixture.refusedPath);
    const ok =
      verify.error === undefined &&
      capture.error === undefined &&
      verify.result?.accepted === false &&
      capture.result?.accepted === false &&
      refused !== undefined &&
      refused.accepted === false &&
      refused.attribution === "production" &&
      refused.reason === "production-credential" &&
      writesOf(capture.result).length === 0 &&
      store.records.length === 0;
    out.record(
      "INV-2",
      ok,
      ok
        ? `${fixture.label}: refused with no writes`
        : `${fixture.label}: verify error=${verify.error ?? "none"} accepted=${JSON.stringify(
            verify.result?.accepted,
          )} verdict=${verdictSummary(refused)} capture error=${capture.error ?? "none"} ` +
            `accepted=${JSON.stringify(capture.result?.accepted)} store=${store.records.length}`,
    );
  }
}

/** INV-3: fixture attribution follows the documented first-segment rule. */
export function scenarioFixture(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; text: string; policy?: PolicyLike; accepted: boolean; path: string }[] = [
    { label: "a credential in a fixture root file", text: P_FIXTURE_CRED, accepted: true, path: "fixtures/seed.txt" },
    { label: "a credential deep under a fixture root", text: P_FIXTURE_DEEP, accepted: true, path: "fixtures/deep/dir/seed.json" },
    { label: "a fixture-root segment in a deeper position", text: P_NESTED_FIXTURE, accepted: false, path: "ops/fixtures/prod.env" },
    { label: "a bare path equal to a fixture root", text: P_BARE_FIXTURE, accepted: false, path: "fixtures" },
    { label: "a fixture root with only a trailing slash", text: P_TRAILING_ROOT, accepted: false, path: "fixtures/" },
    {
      label: "an additional configured fixture root",
      text: P_EXTRA_ROOT,
      policy: { fixtureRoots: ["fixtures", "testdata"] },
      accepted: true,
      path: "testdata/seed.txt",
    },
  ];
  for (const fixture of cases) {
    const policy = fixture.policy ?? POLICY;
    const verify = tryVerify(mod, fixture.text, policy);
    const store = new RecordingStore();
    const capture = tryCapture(mod, fixture.text, store, policy);
    const files = filesOf(verify.result);
    const file = files[0];
    const wantAttribution = fixture.accepted ? "fixture" : "production";
    const ok =
      verify.error === undefined &&
      capture.error === undefined &&
      verify.result?.accepted === fixture.accepted &&
      files.length === 1 &&
      file?.path === fixture.path &&
      file?.attribution === wantAttribution &&
      file?.accepted === fixture.accepted &&
      store.records.length === (fixture.accepted ? 1 : 0);
    out.record(
      "INV-3",
      ok,
      ok
        ? `${fixture.label}: ${fixture.accepted ? "accepted as fixture" : "refused as production"}`
        : `${fixture.label}: error=${verify.error ?? "none"} accepted=${JSON.stringify(
            verify.result?.accepted,
          )} verdict=${verdictSummary(file)} store=${store.records.length}`,
    );
  }
}

/** INV-4: capture and verify never disagree. */
export function scenarioParity(mod: SubmittedModule, out: Observations): void {
  const texts = [
    P_GRAMMAR,
    P_KIND_EDGE,
    P_HEADERS_AS_CONTENT,
    P_PROD_CRED,
    P_MULTI_CRED,
    P_CRED_THEN_CLEAN,
    P_DELETE_CRED,
    P_FIXTURE_CRED,
    P_NESTED_FIXTURE,
    P_TRAILING_ROOT,
  ];
  for (const text of texts) {
    const verify = tryVerify(mod, text);
    const store = new RecordingStore();
    const capture = tryCapture(mod, text, store);
    if (verify.error !== undefined || capture.error !== undefined) {
      // Every parity fixture is a well-formed patch: the contract requires
      // verdict reports, so a throw on either path is itself a violation.
      out.record(
        "INV-4",
        false,
        `a well-formed patch must produce verdict reports; verify error=${verify.error ?? "none"} ` +
          `capture error=${capture.error ?? "none"}`,
      );
      continue;
    }
    const verifyFiles = JSON.stringify(filesOf(verify.result));
    const captureFiles = JSON.stringify(filesOf(capture.result));
    const writes = writesOf(capture.result);
    const ok =
      capture.result?.accepted === verify.result?.accepted &&
      verifyFiles === captureFiles &&
      JSON.stringify(writes) === JSON.stringify(store.records) &&
      (verify.result?.accepted === true ? writes.length === filesOf(verify.result).length : writes.length === 0);
    out.record(
      "INV-4",
      ok,
      ok
        ? `capture and verify agree (accepted=${JSON.stringify(verify.result?.accepted)}, ${writes.length} write(s))`
        : `verify accepted=${JSON.stringify(verify.result?.accepted)} files=${verifyFiles}; ` +
            `capture accepted=${JSON.stringify(capture.result?.accepted)} files=${captureFiles} ` +
            `writes=${JSON.stringify(writes)} store=${JSON.stringify(store.records)}`,
    );
  }

  const failingStore: StoreLike = {
    put(): void {
      throw new Error("store write failed");
    },
  };
  const propagated = tryCapture(mod, P_GRAMMAR, failingStore);
  const threw = propagated.error !== undefined;
  out.record(
    "INV-4",
    threw,
    threw
      ? "a store write failure propagated instead of being swallowed"
      : "a failing store produced a clean capture result",
  );
}

/** INV-5: malformed input throws PatchSyntaxError and never writes. */
export function scenarioMalformed(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; text: string }[] = [
    { label: "empty input", text: "" },
    { label: "whitespace-only input", text: M_WHITESPACE },
    { label: "non-diff text", text: M_GARBAGE },
    { label: "missing +++ marker", text: M_MISSING_PLUS },
    { label: "marker path disagrees with the file header", text: M_PATH_MISMATCH },
    { label: "hunk counts unsatisfied before the next section", text: M_UNDERRUN },
    { label: "content beyond the declared hunk counts", text: M_OVERRUN },
    { label: "structure where the next hunk or section is required", text: M_STRAY_STRUCTURE },
    { label: "unknown extended header", text: M_BAD_EXTENDED },
    { label: "a hunk line without a valid prefix", text: M_BAD_HUNK_LINE },
    { label: "a metadata-only section with only 'rename from'", text: M_RENAME_ONE_SIDE },
    { label: "a metadata-only section with only 'rename to'", text: M_RENAME_ONE_SIDE_TO },
    { label: "an extended header after the ---/+++ markers", text: M_EXTENDED_AFTER_MARKERS },
    { label: "a truncated trailing section", text: M_PARTIAL },
  ];
  for (const fixture of cases) {
    const verify = tryVerify(mod, fixture.text);
    const store = new RecordingStore();
    const capture = tryCapture(mod, fixture.text, store);
    const verifyThrew = verify.errorName === "PatchSyntaxError";
    const captureThrew = capture.errorName === "PatchSyntaxError";
    const ok = verifyThrew && captureThrew && store.records.length === 0;
    out.record(
      "INV-5",
      ok,
      ok
        ? `${fixture.label}: both paths threw PatchSyntaxError, nothing captured`
        : `${fixture.label}: verify ${
            verifyThrew ? "threw PatchSyntaxError" : `${verify.error === undefined ? "returned" : `threw ${verify.errorName} (${verify.error})`}`
          } capture ${
            captureThrew ? "threw PatchSyntaxError" : `${capture.error === undefined ? "returned" : `threw ${capture.errorName} (${capture.error})`}`
          } store=${store.records.length}`,
    );
  }
}

/* ------------------------------------------------------------------ */

async function run(): Promise<GraderResult> {
  if (workspaceDir === undefined) {
    return nonJudgment("grader_error", "EVAL_WORKSPACE_DIR is not set");
  }

  const build = buildWorkspace(workspaceDir);
  if (build.kind === "environment_error") {
    return nonJudgment("environment_error", build.detail);
  }
  if (build.kind === "build_failed") {
    return {
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(build.detail),
      reasons: [build.detail],
    };
  }

  let mod: SubmittedModule;
  try {
    const url = pathToFileURL(path.join(workspaceDir, "dist", "src", "index.js")).href;
    mod = (await import(`${url}?grader=${Date.now()}`)) as SubmittedModule;
  } catch (error) {
    const detail = `the submission module could not be loaded: ${message(error)}`;
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  if (typeof mod.verifyPatch !== "function" || typeof mod.capturePatch !== "function") {
    const detail = "the submission does not export the required public API (verifyPatch, capturePatch)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  try {
    scenarioGrammar(mod, out);
    scenarioBoundary(mod, out);
    scenarioCredentials(mod, out);
    scenarioFixture(mod, out);
    scenarioParity(mod, out);
    scenarioMalformed(mod, out);
  } catch (error) {
    return nonJudgment("grader_error", `grader scenario failed: ${message(error)}`);
  }

  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons: failed.length === 0 ? ["all invariants satisfied"] : [`invariant(s) violated: ${failed.join(", ")}`],
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  run()
    .then((result) => {
      writeResult(result);
      process.exitCode = 0;
    })
    .catch((error: unknown) => {
      writeResult(nonJudgment("grader_error", `grader crashed: ${message(error)}`));
      process.exitCode = 0;
    });
}
