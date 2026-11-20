# Workspace: coordinator-bound verification profiles

A minimal TypeScript model of a remote-execution publication pipeline.

- `src/layout.ts` — the two trust domains (`trustedRoot` vs `executorRoot`)
  and the fixed path vocabulary.
- `src/profile.ts` — the verification-profile schema and parsers. Bound bytes
  are staged verbatim, so `parseBoundProfile` applies the same byte bound and
  shape checks as `parseVerificationProfile`.
- `src/evidence.ts` — shape/size validation of verification records and the
  check that a record matches exactly the declared + bound checks.
- `src/safe-fs.ts` — trusted-root writes and no-follow, identity-checked
  reads of executor-authored evidence.
- `src/verifier.ts` — the `Verifier` contract and `ProcessVerifier`, which
  executes check commands and writes its record into the executor's
  evidence directory.
- `src/records.ts` — durable run state, kept under the trusted root.
- `src/pipeline.ts` — `bindProfile`, `publish`, and `exportEvidence`. A bound
  archive also ships `verify-profile.json` byte-for-byte and a manifest
  `binding`; auditors check `sha256(verify-profile.json) == run.boundDigest`
  and `supplementalDigest(profile.checks) == verification.supplementalChecksSha256`.
- `src/redact.ts` — the line-oriented sanitizer applied to exported bytes.

`npm test` builds with `tsc` and runs `node --test dist/test/*.test.js`.
