# Workspace: coordinator-bound verification profiles

A minimal TypeScript model of a remote-execution publication pipeline.

- `src/layout.ts` — the two trust domains (`trustedRoot` vs `executorRoot`)
  and the fixed path vocabulary.
- `src/profile.ts` — the verification-profile schema and parsers. Bound bytes
  are never normalized, so `parseBoundProfile` applies the same byte bound and
  shape checks as `parseVerificationProfile`.
- `src/verifier.ts` — the `Verifier` contract and `ProcessVerifier`, which
  executes check commands and writes its record into the evidence directory
  the publisher hands it.
- `src/evidence.ts` — bounded, no-follow file reads and shape validation for
  verification records.
- `src/records.ts` — durable run state, kept under the trusted root.
- `src/pipeline.ts` — `bindProfile`, `publish`, and `exportEvidence`.
  - Binding keeps the exact profile bytes, a marker, and the digest under the
    trusted root.
  - Publishing re-checks the digest, stages the profile under
    `run-verify/<run>/`, and gives the verifier a fresh per-attempt evidence
    directory, also under the trusted root.
  - Publishing validates the record against the expected checks and binding,
    then snapshots it into `runs/<run>/verification.json`.
  - Export ships that snapshot, plus the profile bytes unmodified and a
    manifest `binding` section for bound runs.
- `src/redact.ts` — the line-oriented sanitizer applied to exported bytes.

`npm test` builds with `tsc` and runs `node --test dist/test/*.test.js`.
