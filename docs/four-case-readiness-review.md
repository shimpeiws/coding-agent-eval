# Batch readiness review — four new Mode A cases (#163)

Independent readiness review executed 2026-11-03 on `origin/main` at base
commit `d191db1` (tip at review start). Reviewer: Devin agent run for #163
in a fresh session and worktree — a separate session from every
implementation run (#145/#146/#149/#150 were implemented by Devin runs;
the operator ruled a separate session satisfies the independence
requirement). This is a quality gate between implementation and frontier
trials, not a trial campaign; no model was run for readiness.

Per-case evidence (materials examined, findings, commands, source-access
depth, limitations) lives in each `cases/<slug>/review.md`. This file is
the index and decision matrix.

## Verdict matrix

| Slug | Source | Contract | Grader fairness | Controls (pos/neg/single-defect) | Isolation | Distinctness | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `durable-fix-judgment-on-noncompletion` | cw #349 + fix PR #350, re-read | pass | pass (one artifact fixed here) | 8/8 subtests (2 pos, 5 neg, starter) | clean | pass (intentional sibling overlap) | **ready** |
| `unbound-shadow-findings-provenance` | hs issue `HS-493`, re-read | pass | pass | 11/11 (2 pos, 8 neg, starter) | clean | pass | **ready** |
| `partial-propose-publication-recovery` | cw issue `CW-307`, re-read | pass | pass | 11/11 (2 pos, 8 neg, starter) | clean | pass | **ready** |
| `terminal-card-live-run-reconciliation` | hs issue `HS-500`, re-read | pass | pass | 11/11 (2 pos, 8 neg, starter) | clean | pass | **ready** |

"Controls" counts are control subtests of each case's root regression
(`dist/scripts/lib/<slug>.test.js`), excluding the parent suite test:
every control is staged on a fresh
workspace, isolation-scanned, installed offline, public-tested, graded
against its declared invariant signature; the pristine starter must fail
by judged behavior and a clean reference replay must be reproducible.

Source legend: `cw` = private worker repository; `hs` = private setup
repository. Identifiers are opaque per `docs/confidentiality.md`.

## Findings handled in this PR

- **Grader artifact corrected (INV-2 of
  `durable-fix-judgment-on-noncompletion`).** The retry scope-guidance
  assertion matched near-verbatim phrasing against submission-authored
  free text, while `task.md` pins three semantic elements, not a
  phrasing — a semantically correct paraphrase would have produced a
  false failure. The assertion now checks the three published elements
  at keyword level. `defective-deadline-blind-retry` still fails INV-2
  and only INV-2; every other control keeps its declared signature
  (full regression re-run post-correction). The case's grader digest
  changed; `validation.md` carries no digest block, so post-correction
  identities are recorded in the case `review.md`.
- **Non-blocking observations.** `durable-fix-judgment-on-noncompletion`'s
  `validation.md` lacks the recorded-identities block the older cases
  use — digests recorded in `review.md` instead. The INV-2 check remains
  element-presence, not semantic: a contrary-semantics keyword salad can
  pass where element binding was rejected for reintroducing false
  negatives — a disclosed narrow false-positive residual recorded in the
  case `review.md`. Each `review.md` discloses source-access limitations
  (unfetched upstream diffs; one unresolvable incident cross-reference).

## Gate coverage per the issue protocol

- Contract/fidelity audit incl. recorded private-source provenance and
  re-verification that each retained mechanism maps to the public
  contract: per case.
- Positive controls (reference + structurally independent alternative):
  pass all invariants, all four.
- Aggregate defective + every declared single-defect control: each fails
  its declared behavioral target after a successful public build — not a
  build/import/setup failure — all four.
- Starter fails by judged behavior (throwing stubs), not posture.
- Deterministic repeated grades: clean reference replay asserted
  reproducible inside every per-case regression.
- Private-material isolation: `npm run check:isolation -- <slug>` clean
  for all four; the per-case test also scans every staged control.
- Distinctness: pairwise mechanism comparison against the 23 ready
  cases, recorded per review.md; the flagged family
  (`durable-fix-judgment-on-noncompletion` vs
  `durable-decision-carry-forward`, same incident) is a documented,
  intentional narrower emphasis, not a duplicate measurement.

## Effect on the corpus

All four cases promote `draft → ready`. The corpus is now 27 ready
cases. The 23 previously ready cases, their frozen tasks, graders and
trial results are untouched (`git diff` shows changes only inside the
four case directories, this index, README, `docs/experiments.md`, the
new experiment config, and the batch and report records under `docs/`). Frontier trials are the separately frozen `frontier-24`
experiment under #163; readiness is not admission.
