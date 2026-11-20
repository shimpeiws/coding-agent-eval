# Workspace: coordinator-bound verification profiles

A minimal TypeScript model of a remote-execution publication pipeline.

- `src/layout.ts` — the two trust domains (`trustedRoot` vs `executorRoot`)
  and the fixed path vocabulary.
- `src/profile.ts` — the verification-profile schema and parsers. The byte
  bound applies to coordinator-supplied input; `parseBoundProfile` re-parses
  already-bound bytes (shape checks only) for consumers of the staged copy.
- `src/verifier.ts` — the `Verifier` contract and `ProcessVerifier`, which
  executes check commands and writes its record into the executor's
  evidence directory.
- `src/records.ts` — durable run state, kept under the trusted root.
- `src/pipeline.ts` — `bindProfile`, `publish`, and `exportEvidence`. The
  unbound publication path works; the bound path is the feature to
  implement.
- `src/redact.ts` — the line-oriented sanitizer applied to exported bytes.

`npm test` builds with `tsc` and runs `node --test dist/test/*.test.js`.
