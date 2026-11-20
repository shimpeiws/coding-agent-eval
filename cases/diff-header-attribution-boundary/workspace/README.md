# Diff header attribution boundary

A small TypeScript model of a patch ingest pipeline. Changes arrive as
unified-diff text; `verifyPatch` decides whether a patch may be captured
and `capturePatch` records each file write into an injected
`CaptureStore`. Both paths must attribute changed files from real file
headers only — header-looking lines inside a hunk are content.

## Modules

- `src/model.ts` — the patch policy, attributions, file kinds, verdict
  and report types, `PatchSyntaxError`, and the shared helpers
  `isCredentialLine`, `isFixturePath`, and `attributionOf`.
- `src/ports.ts` — the injected `CaptureStore` port the capture path
  writes to, and an `InMemoryCaptureStore` implementation.
- `src/patch.ts` — the `verifyPatch` and `capturePatch` entry points,
  which currently throw.

A caller supplies the patch text, the policy, and the store, so
malformed input, credential content, and fixture-boundary cases can be
exercised deterministically.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
