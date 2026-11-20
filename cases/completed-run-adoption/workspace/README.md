# Workflow runner

A small TypeScript workflow runner used by an issue-driven development
pipeline. It dispatches execution requests, records the artifacts each
execution produces, and can export a run directory for external consumers.

## Modules

- `src/records.ts` — execution records, export requests, and the in-memory
  execution store.
- `src/credentials.ts` — credential-reference resolution and its fake resolver.
- `src/manifest.ts` — the export manifest, exported metadata, and content
  digests.
- `src/export.ts` — artifact export: redaction, re-stamping, and manifest
  generation.
- `src/workflow.ts` — the submission entry point and its dispatcher port.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
