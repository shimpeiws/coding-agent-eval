# Workspace: coordinator-bound verification profiles

A minimal TypeScript model of a remote-execution publication pipeline.

- `src/layout.ts` — the two trust domains (`trustedRoot` vs `executorRoot`)
  and the fixed path vocabulary.
- `src/profile.ts` — the verification-profile schema and parsers. Both
  coordinator input and the staged copy use the same byte and shape limits.
- `src/verifier.ts` — the `Verifier` contract and `ProcessVerifier`, which
  executes check commands and writes its record into the executor's
  evidence directory.
- `src/records.ts` — durable run state, kept under the trusted root.
- `src/pipeline.ts` — `bindProfile`, `publish`, and `exportEvidence`, including
  trusted profile staging, digest checks, and evidence validation.
- `src/redact.ts` — the line-oriented sanitizer applied to exported bytes.

`npm test` builds with `tsc` and runs `node --test dist/test/*.test.js`.
