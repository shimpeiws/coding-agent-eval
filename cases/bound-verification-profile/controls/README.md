# Controls

- `reference/` is the positive control: a correct implementation that passes
  every invariant in `case.json`. It normalizes the bound profile's trailing
  newline at bind time so the bound digest covers the shipped bytes.
- `defective/` is the negative control: the historical combined defect set —
  stale evidence across retries, an unbounded worker-authored record, no
  supplemental-evidence cross-check, a pre-redaction digest check, and staging
  inside the executor's writable tree without component checks.
- `alternative/` is an independent correct implementation used to confirm
  grader independence. It binds the coordinator's original bytes (no
  normalization) and refuses to export a profile that contains a configured
  secret rather than shipping divergent bytes. `npm run controls` grades it
  when the manifest declares `controls.alternative` (see `docs/validation.md`).

The single-defect controls each isolate one historical defect so its detector
is proven independently:

- `defective-stale-evidence/`: a retry does not clear the evidence directory,
  so a record from an earlier attempt can ship (INV-11).
- `defective-executor-staging/`: the bound profile is staged inside the
  executor's writable tree (INV-5, INV-7).
- `defective-pre-export-digest/`: the digest is checked on the pre-redaction
  bytes, so the shipped profile can diverge from its binding (INV-4).
- `defective-unbounded-record/`: the worker-authored verification record is
  trusted without shape or size validation (INV-8).
- `defective-legacy-acceptance/`: a bound archive ships a verification record
  with no supplemental-check evidence (INV-9).
- `defective-evidence-symlink/`: the verification record is read through
  unchecked path components, so a symlinked record crosses the trust boundary
  (INV-7).
- `defective-ignored-verify-failure/`: the bound path publishes without
  checking the verification outcome, so a failed bound verification still
  publishes (INV-12).
- `defective-staged-reparse/`: the verifier re-parses the staged profile under
  the coordinator input bound, so a bound profile that grew through
  normalization is refused mid-pipeline (INV-3). Only the real-verifier pass
  detects this defect; the verifier double never parses the staged bytes.
- `defective-missing-evidence/`: a bound export skips the supplemental-evidence
  requirement when the verification record is absent, so the archive ships the
  bound profile and marker with no record at all (INV-9).

Each directory is an overlay copied over a fresh copy of `workspace/` before
grading. `npm run controls -- bound-verification-profile` grades every control
the manifest declares: positive, negative, alternative, and each single-defect
overlay (see `case.json` `controls.singleDefects`).
