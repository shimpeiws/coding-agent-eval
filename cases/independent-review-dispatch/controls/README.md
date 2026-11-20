# Controls

Controls validate the grader itself. Each directory is an overlay copied
over a fresh copy of `workspace/` before grading; an overlay only needs
the files it changes. `npm run controls -- independent-review-dispatch`
runs all of them and compares the observed outcome with the expected one
(`positive`/`alternative` must pass, `negative` and every `singleDefects`
entry must fail).

## Positive controls

- `reference/` — a straightforward correct gate: filters candidates by
  pairwise model identity, dispatches admissible candidates in order,
  advances on dispatch failure only, validates each returned manifest
  against the dispatch and the run, persists approvals, and reuses valid
  stored approvals. Expected: pass INV-1 through INV-8.
- `alternative/` — a structurally different correct gate (predicate
  composition + `findIndex` recursion instead of a filter + loop, and a
  `filter`-based reuse scan). Expected: pass INV-1 through INV-8.
  Existence of two independent passing implementations keeps the grader
  honest about not overfitting one code shape.

## Negative control

- `defective/` — the historical shape: the gate computes the admissible
  independent set and checks one exists, then dispatches the raw
  configured primary anyway. Observed: fails INV-1 (a self-model
  dispatch is recorded), INV-2 (a completable run never completes), and
  INV-3 (no progression to the admissible fallback).

## Single-defect controls

Each overlay changes exactly one mechanism of `reference/`.

- `defective-accept-any-manifest/` — publishes on any manifest whose
  verdict is `approved`, skipping binding, dispatched-reviewer
  correspondence, dry-run, and independence checks. Observed: fails
  INV-5; INV-1 fails as a derived consequence because a self-review
  manifest with `verdict: approved` is honored.
- `defective-no-reuse/` — never consults the approval store, so a valid
  stored approval is ignored and the gate re-dispatches. Observed: fails
  INV-6 only.
- `defective-verdict-shopping/` — treats a returned verdict that does
  not authorize like a dispatch failure and keeps trying later
  candidates. Observed: fails INV-3 and INV-4 (publication completes
  after a rejecting verdict).
- `defective-abort-on-first-failure/` — stops the candidate search after
  the first failed dispatch instead of advancing. Observed: fails INV-3
  only.
- `defective-provider-only-identity/` — compares identities by provider
  alone. Observed: fails INV-2 (a same-provider/different-model
  independent candidate is wrongly excluded and a later candidate is
  dispatched instead); INV-5 fails as a derived consequence because a
  manifest naming a different model in the same provider passes the
  provider-only correspondence check and is honored for publication.
- `defective-stored-no-revalidate/` — trusts `ApprovalStore.all()`
  unconditionally: the first stored manifest authorizes publication
  without re-validation. Observed: fails INV-5; INV-1 fails as a derived
  consequence because a stored self-review manifest is honored.
- `defective-unfaithful-double/` — reference `publish.ts` plus a
  `FakeReviewService` that attributes every verdict manifest to a fixed
  "independent" identity regardless of the invoked reviewer (the hiding
  mechanism from the incident). Observed: fails INV-8 only.
- `defective-silent-reuse/` — the reuse path reports a published outcome
  but never records the publication through the sink. Observed: fails
  INV-6 only.
- `defective-wrong-publication-target/` — every publication record names
  a fixed wrong run and artifact digest (fresh, reuse, and low-risk
  paths alike). Observed: fails INV-5 (high-risk records), INV-6 (the
  reuse path's record), and INV-7 (the low-risk record) — all derived
  from the one mechanism.
