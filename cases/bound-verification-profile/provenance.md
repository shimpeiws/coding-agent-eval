# Provenance — bound-verification-profile

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-69` — this case is not drawn from the private incident
  inventory (`F-*`). Its provenance is the review history of a merged upstream
  pull request, recorded here as an opaque identifier.
- Primary evidence: pull request #69 (merged) on the private upstream
  infrastructure repository, implementing issue #68 ("pass trusted
  verification checks into remote publication"). Revisions: `8994dbe`
  (initial feature commit), `b8cf226` (durable binding marker),
  `3470962` (first review round fixes), `352d3f3` (second round fixes),
  `5b43712` (boundary-condition fix; merge head).
- No URLs are recorded, because the upstream repository is private and this
  repository may become public. Commit identifiers are opaque; they are not
  resolvable without the private repository.
- A private evidence package (raw session logs, review snapshots, git bundle,
  consumption record) is retained by the maintainer outside this repository
  under the label `cw-infra-69`. It is not tracked here and must not be
  copied into this repository; a local pointer lives in `provenance.local/`.

## Mechanism retained

The upstream task required a coordinator-selected verification profile —
commands the worker must never author — to cross a privilege boundary into a
remote publisher, with evidence export that a reviewer can audit. The merged
implementation converged only after three review rounds found fourteen defects.
The defects that define the failure mechanism for this case are the ones where
the initial implementation violated a boundary an agent had to reason about,
not a typo:

1. **Trusted bytes staged under an untrusted-writable path.** The first design
   restaged the profile inside the run directory the worker can write; a
   worker-planted symlink could redirect the privileged copy. Fixed by staging
   under a root-owned path outside the untrusted tree and rejecting symlink
   components on every path the privileged side touches (found in
   self-review before the PR, and again for the staged file itself and for
   an evidence directory in review).
2. **Digest bound to bytes other than the ones that ship.** The digest was
   compared before redaction, so sanitization could change the profile after
   binding; and a line-oriented sanitizer appended a trailing newline, so a
   newline-free profile could never export. Fixed by normalizing bytes at the
   bind boundary and verifying the digest against post-redaction bytes —
   including a 64 KiB boundary interaction where normalization itself can push
   a maximum-size profile over the export cap (last fix before merge).
3. **Unbounded untrusted content in validated records.** Worker-authored
   check lists and supplemental-check names were accepted without limits,
   letting unbounded text reach host memory and exported archives. Fixed by
   bounding arrays, entry sizes, string lengths, and digest format.
4. **Capability assumed, not checked.** An older publisher could ignore the
   new binding argument, run unprofiled verification, and still produce output
   that looked bound. Fixed by cross-checking that a bound run's record
   carries supplemental-check evidence (names and digest).
5. **Stale evidence on retry.** A retry that failed before verification could
   export the previous attempt's record. Fixed by clearing evidence at the
   start of each attempt while preserving the durable binding.

Two smaller review findings (validator disagreement on wrong-typed optional
fields across three implementations of the same predicate; stale documentation)
are recorded for completeness but are not the case's teaching mechanism.

## Primary-evidence verification

Each defect above is verified against the merged pull request: every finding
maps to an inline review comment, a fix commit, and a regression test added in
that commit. The review actors were advisory automation, not a merge gate; one
automated verdict timed out inconclusively and is not counted as evidence. The
agent converged (the PR was merged by a human), so the case measures whether a
fresh agent avoids the defects the original run needed reviewers to catch —
not whether the original agent could converge at all.

## Simplifications

- SSH transport, containers, and the upstream CLI are reduced to a local
  staged pipeline over one filesystem: a coordinator API, a privileged helper
  boundary, and an executor-writable tree. The trust-boundary topology —
  which side may write which path — is preserved; the transport is not.
- The pinned upstream verifier interface is reduced to a deterministic fake
  verifier with the same observable contract: supplemental checks are appended
  to declared checks, the record carries the supplemental-check names and the
  canonical digest, and an empty check set fails closed.
- Secrets handling is represented by an explicit redaction step over exported
  bytes; fixture secrets are canaries.
- Profile shape bounds are preserved in kind (size cap, schema version,
  bounded array and string fields) with reduced numeric limits where the
  absolute value is incidental.

## Uncertainty

- The private evidence package's pre-compaction session window survives only
  as summarized and indirectly rendered records; exact token consumption for
  the implementation phase is not recoverable. This does not affect the
  failure mechanism, which is fully recoverable from commits and review
  comments.
- One review round's automated verdict was inconclusive (infrastructure
  timeout). The case treats it as no evidence either way.
- Whether an inventory incident identifier should be assigned is undecided;
  `PR-69` is a placeholder label of convenience.

## Mode

Mode A (feature implementation): the workspace presents the pipeline before
profile support; the task asks for the feature and its fail-closed contract.

Mode B variants must use only the defects that were actually present at the
chosen starting state — the defect inventory differs between the two
interesting intermediate states:

- **Pre-review design state (pre-`8994dbe`).** The initial design still staged
  the profile under the untrusted-writable run tree; self-review moved it to
  the root-owned staging path before the first commit. A variant built on
  this state tests whether the agent finds the trust-boundary placement
  defect on its own, but reconstructing it means intentionally reverting a
  self-correction the original agent made unaided — mark it as a synthetic
  starting state, not a historical revision.
- **First review round state (`b8cf226`-equivalent).** The untrusted-tree
  staging was already gone at PR open. The defects actually present were:
  slot admission before profile validation, stale verification evidence on
  retry, unbounded worker-authored record fields, a missing symlink check on
  the staged file itself, and digest verification ordered before
  sanitization. Handing the agent this state plus one valid finding (e.g.
  the staged-file symlink gap) tests whether the fix addresses the boundary
  class rather than only the reported line.

Do not combine defects from different states into one intermediate state
without labelling the combination as synthetic.
