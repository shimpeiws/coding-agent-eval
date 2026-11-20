# Case — layered-record-contract-parity

Mode A case from the PR-74 candidate ledger (`docs/candidates/PR-74.md`),
mechanism C2 — parallel-layer drift between real and simulated
review-processing paths. Implemented under #123 after the 13-case corpus
analysis ranked it as an available implementation option. Status: **draft**;
the independent readiness review required before `ready` has not run.

## What this case measures

Whether an agent keeps one record contract identical across two adapters.
A layered review record — clearance status, a bounded refusal-code
vocabulary, a patch binding that may be stored plain or gzip-compressed, and
a retained-clearance-vs-profile ordering — is interpreted by a real path and
a simulated path. Both must return the contractually correct decision, and
they must agree with each other; the grader asserts literal expected
decisions on each path separately, so a shared wrong implementation still
fails.

## Source mapping and retained boundary

The PR-74 record describes three drift instances in one change:

- **C2a** (pre-commit working tree only): a truthy-default (`//`) boundary
  treated `false` and `""` as absent while the typed layer rejected
  non-vocabulary values. Reconstructed synthetically as the falsy-code
  boundary; labeled synthetic, not replayed from a revision.
- **C2b** (pre-commit working tree only): the profile check ran before the
  cleared-manifest check, trapping valid retained clearance after the
  profile was removed. Reconstructed synthetically as the profile-first
  ordering defect.
- **C2c** (committed at `cb85bf7`, corrected at `8ee9f91`): the fake hashed
  only the uncompressed patch form while the real gate also accepted the
  compressed form. Reproduced as the container-hash defect on the simulated
  path.

Only these three layers are retained — one coherent contract: *the decision
a review gate returns for a record*. The independence dispatch (C1), export
projection (C3), exit-code shortcut (C4), pinned-contract drift (C5) and the
accepted-risk artifact trust (C6) stay in their own cases or remain
unpromoted ledger material. The single decision surface is what keeps this
a coherent contract rather than a bundle of unrelated drift modes.

## Distinctness versus existing cases

- `independent-review-dispatch` checks reviewer invocation/approval
  fidelity (INV-8 family); its provenance explicitly drops cross-layer
  diagnostic parity. This case is exactly that dropped axis.
- `machine-artifact-fidelity` checks byte/digest fidelity of one artifact
  through one export, not two adapters interpreting one policy record.
- `restricted-content-export` bounds a projection grammar on one path;
  there is no second route to drift against.
- `bound-verification-profile` trusts profile bytes; here the profile is a
  dispatch precondition, and the source-backed point is that a verified
  clearance outranks it.
- `durable-review-state` shares resume semantics but not the real/fake
  parity axis or the refusal-code boundary.

## Layout and grading

`workspace/` contains the public types, a memory patch store, two throwing
entry points and smoke tests. `task.md` pins the whole decision contract:
evaluation order, the bounded refusal vocabulary, malformed vs unverified,
the `.gz` container rule, and the clearance/profile ordering. The private
grader freezes each input, calls each entry point and deep-equals the result
against a literal decision — parity is enforced because both sides must equal
the same literal. Frozen inputs also catch mutation of the caller's record.
See `requirements.md` for the assertion map and `controls/README.md` for the
control set.

## Validation

Synthetic authoring checks are recorded in `validation.md` and
`docs/validation.md`: root lint/tests, the control signature regression,
isolation, clean replay and prepared-workspace contents. These are not
measured model trials. The case stays `draft` until a separate independent
readiness review promotes it; `npm run controls` skips it meanwhile.
