# Provenance — layered-record-contract-parity

Maintainer-only; never copied to an agent workspace.

- Incident label: `PR-74` — a merged upstream pull request implementing a
  bounded diagnostic vocabulary through a layered pipeline plus an
  independent-review gate. Revisions `cb85bf7` (first review round) and
  `8ee9f91` (merge head) are opaque identifiers; the upstream repository is
  private and may not be linked or referenced by URL.
- Source lead: mechanism **C2 — parallel-layer drift** in
  `docs/candidates/PR-74.md`, selected by the 13-case corpus comparison as
  the next implementation option for this environment axis.
- Private evidence package: label `cw-infra-74` (pointer:
  `provenance.local/`). Nothing from the package is tracked here.

## Observed versus reconstructed

- **C2c — observed at a revision.** At `cb85bf7` the test fake hashed only
  the stored uncompressed patch form while the real gate accepted the
  gzip-compressed representation of the same patch; `8ee9f91` makes the fake
  decompress before hashing. Found independently by the automated review
  (`BUG_0002`) and the advisory shadow review. No upstream test exercised
  the compressed branch. The `defective` control reproduces this mechanism:
  the simulated path hashes the bytes the store serves, not the decoded
  content.
- **C2a — pre-commit working tree only.** A truthy-default (`//`) boundary
  treated `false` and `""` as absent while the typed layers rejected
  non-vocabulary refusal codes. No revision contains the defect; the
  `defective-falsy-code` control is a labeled synthetic reconstruction of
  the mechanism described in the package's review-resolution log.
- **C2b — pre-commit working tree only.** The verification-profile check
  ran before the cleared-manifest check, so a removed profile trapped even a
  bound cleared manifest (a liveness trap, not a halt). No revision contains
  the defect; `defective-profile-first` is a labeled synthetic
  reconstruction.

C2a/C2b pre-commit bytes are partially recoverable from the package's
recorded edit diffs; this case does not claim byte fidelity for them — it
rebuilds the *mechanism* each describes and labels the reconstruction
synthetic, matching the candidate map's verification-level column.

## Coherent contract and exclusions

The retained boundaries form one public contract — the decision a review
gate returns for a record — because all three drifts sit on the same
interpretation: whether a record authorizes resume. The refusal-code
vocabulary (C2a) decides which records are even well-formed; the clearance
binding over patch representations (C2c) decides what resume may claim; the
profile ordering (C2b) decides whether retained clearance survives
environment changes. C1 (independent dispatch), C3 (export projection),
C4 (exit-code shortcut), C5 (pin/doc drift) and C6 (accepted artifact-trust
risk) are deliberately excluded: C1 and C3 already have cases, and C4–C6 do
not share this decision surface.

## Eval-side contract decisions (not upstream spec)

- The decision vocabulary (`resume` / `review` / `halt`) and the reason
  strings (`no-clearance`, `unverified`, `profile-missing`, `malformed`,
  `refused:<code>`) are pinned here for deterministic grading. Upstream
  spoke of resume-without-redispatch, fail-closed boundaries and a liveness
  trap, not of this literal vocabulary.
- An *unverifiable* clearance (unserved ref, digest mismatch, undecodable
  container) is review-required, not a halt: the record claimed a clearance
  that evidence does not support, so the owed step is a fresh dispatch. The
  upstream record shows only that such a manifest "does not resume".
- `unverified` outranks `profile-missing`: a clearance claimed but failed is
  reported as unverified even when no profile is installed.
- Unknown record fields are ignored; only the declared shape is validated.
- Malformed inputs are defined exhaustively in `task.md` (non-object,
  non-enum status, refused with invalid code, cleared with mis-shaped patch
  binding); each halts identically on both paths.
- Refusal code is interpreted only under `status: "refused"`; the patch
  binding only under `"cleared"`.
- Whether the two paths share one interpreter or are independent adapters is
  unconstrained; the `alternative` control demonstrates the independent
  design.

## Sharing and licence

All manifests, patch bytes, profile names and codes are newly authored
synthetic values. No private source bytes, identifiers, paths, host data or
upstream URLs are included. Code and documentation are contributed under
this repository's MIT licence; lockfiles reuse the existing pinned public
registry toolchain.
