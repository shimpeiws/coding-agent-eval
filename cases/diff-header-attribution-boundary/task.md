# Task: ingest unified patches behind an attribution boundary

You are working in a TypeScript model of a patch ingest pipeline. Changes
arrive as unified-diff text. `verifyPatch` decides whether a patch may be
captured; `capturePatch` records each file write into an injected
`CaptureStore`. Both paths must attribute every changed file from the
patch's real file headers — and only its real file headers — because a
misattributed file can slip credential content past the fixture policy.

`src/model.ts` holds the `PatchPolicy`, `Attribution`, `FileKind`,
`FileVerdict`, `VerifyReport`, `CapturedWrite`, `CaptureReport` types, the
`PatchSyntaxError` class, and the shared helpers `isCredentialLine`,
`isFixturePath`, and `attributionOf`. `src/ports.ts` holds the
`CaptureStore` port and an `InMemoryCaptureStore` implementation.
`src/patch.ts` holds the two entry points, which currently throw.

Implement `verifyPatch` and `capturePatch` in `src/patch.ts`:

```ts
verifyPatch(patchText: string, policy: PatchPolicy): VerifyReport
capturePatch(patchText: string, policy: PatchPolicy, store: CaptureStore): CaptureReport
```

## Supported patch grammar

A patch is LF-separated text. One optional trailing newline at end of
input is permitted; an empty or whitespace-only input is not a patch.

A patch is a sequence of one or more **file sections**. Each section is:

1. A file header line `diff --git a/<old> b/<new>` where `<old>` and
   `<new>` are non-empty paths containing no whitespace.
2. Zero or more extended header lines, each matching one of:
   `index …`, `old mode …`, `new mode …`, `new file mode …`,
   `deleted file mode …`, `similarity index …`, `dissimilarity index …`,
   `copy from <path>`, `copy to <path>`, `rename from <path>`,
   `rename to <path>`. Extended headers are the only lines permitted
   between the file header and what follows.
3. Then either:
   - a metadata-only section (permitted only when `rename from` and
     `rename to` were both seen): the section ends; or
   - a `--- <old>` line, a `+++ <new>` line, and one or more hunks.

`---` and `+++` carry either `a/<old>` / `b/<new>` or `/dev/null`. They
must agree with the `diff --git` paths: a literal `a/`/`b/` path must be
identical to the corresponding `diff --git` path. `--- /dev/null` marks
a **create**; `+++ /dev/null` marks a **delete**; both cannot be
`/dev/null` in one section.

A hunk is a header `@@ -<o>[,<n>] +<o>[,<n>] @@[ <context>]` followed by
hunk lines. An omitted count means `1`. Each hunk line begins with one
prefix character:

- `" "` context — counts toward both the old and the new count,
- `"+"` added — counts toward the new count; its text (the line minus the
  prefix) is added content,
- `"-"` removed — counts toward the old count,
- `"\"` marker — e.g. `\ No newline at end of file`; counts toward
  neither count and may appear anywhere inside a hunk or immediately
  after its counts are satisfied.

A hunk ends exactly when both declared counts are satisfied. The line
after a complete hunk must be another `@@` header, a `diff --git` file
header, or end of input — anything else is malformed.

**Inside a hunk's declared line budget every line is content.** A hunk
line whose text happens to look like diff structure — `diff --git`,
`---`, `+++`, `@@`, `index`, or any other header-shaped text — is added,
removed, or context content of the enclosing file section. It never
opens a new file section, never changes the enclosing file's path, and
never changes attribution.

## Attribution

A file section's path is its `+++` `b/` path, or its `---` `a/` path for
a delete. The kind is `create`, `delete`, `rename`, or `modify`
(`rename` when `rename from` and `rename to` were both declared, with
or without hunks; `copy from`/`copy to` do not affect the kind).
Attribution comes from `attributionOf`: a path is `fixture` only when
its first segment is listed in `policy.fixtureRoots` and is followed by
a non-empty remainder; every other path — including one with a
fixture-root segment in a deeper position, a bare single-segment path
equal to a root, and a root followed only by a trailing slash — is
`production`.

## Policy

`verifyPatch` parses the patch and reports one `FileVerdict` per
section, in patch order, plus `accepted` for the whole patch:

- A file that adds one or more credential-bearing lines
  (`isCredentialLine`) to a `production`-attributed path is refused with
  `reason: "production-credential"`. Fixture-attributed files are
  exempt; the file's kind is not — a `delete` section that nevertheless
  carries credential-bearing added lines is refused like any other
  kind.
- `accepted` is true only when every section is accepted. Sections are
  still reported individually even when the patch as a whole is refused.

`capturePatch` applies the same parse, attribution, and policy. When the
patch is accepted it calls `store.put` once per section, in patch order,
with `path`, `kind`, `attribution`, and `added` (every added content
line across the section's hunks, in order). `CaptureReport.files`
carries the same verdicts as `verifyPatch` would report for the same
input, and `writes` mirrors the records passed to the store. A refused
patch writes nothing. Capture and verify must never disagree about a
patch's structure, attribution, or verdict.

## Malformed input

Any input that does not satisfy the grammar throws `PatchSyntaxError`:
empty or whitespace-only text, a section missing its `---`/`+++` lines,
a `---`/`+++` path that disagrees with `diff --git`, an unknown extended
header, a hunk whose counts are not satisfied before the next header or
end of input, content lines beyond a hunk's declared counts, a
`/dev/null` on both sides, or any other line the grammar does not
admit. Parsing and policy evaluation complete before the first store
write, so a malformed or refused patch never leaves partial writes in
the store.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
