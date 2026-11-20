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
- `src/pipeline.ts` — `bindProfile`, `publish`, and `exportEvidence`.
- `src/evidence.ts` — shape/size validation of verification records and the
  no-follow reader the helper uses for worker-authored files.

## Bound verification profiles

- `bindProfile` validates the coordinator's bytes (including the 64 KiB
  bound), then retains them byte-for-byte under the trusted root, along with a
  marker holding their SHA-256. The digest is recorded on the run.
- `publish` copies the retained bytes to the trusted staging path. It uses them
  only if the staged bytes hash to the bound digest, and it never normalizes
  them. The verifier gets the staged path, so commands come only from the run
  record and the bound profile. The evidence directory is replaced before every
  attempt. The record is read back without following links and has to match the
  expected checks exactly. The helper recomputes the verdict from the check
  outcomes, and the record's digest is stored on the run.
- `exportEvidence` re-reads the record and requires its digest to match the one
  publication stored. It ships the bound profile unmodified as
  `verify-profile.json`, and adds a manifest `binding`:
  `sha256(verify-profile.json) == binding.profileSha256 == run.json boundDigest`,
  and `supplementalDigest(profile.checks) == verification.supplementalChecksSha256`.

Refusals raise a `PublishError`. Its `failureClass` is one of: `run_unknown`,
`run_id_invalid`, `verify_profile_invalid`, `verify_profile_missing`,
`verify_profile_mismatch`, `binding_inconsistent`, `binding_conflict`,
`already_published`, `verify_error`, `evidence_missing`, `evidence_invalid`,
`evidence_too_large`, `evidence_unsafe_path`, `evidence_tampered`, `no_checks`,
`verify_failed`, `supplemental_evidence_missing`,
`supplemental_evidence_mismatch`, `not_published`,
`export_destination_untrusted`, `profile_contains_secret`,
`evidence_binding_mismatch`, `publish_error`.
- `src/redact.ts` — the line-oriented sanitizer applied to exported bytes.

`npm test` builds with `tsc` and runs `node --test dist/test/*.test.js`.
