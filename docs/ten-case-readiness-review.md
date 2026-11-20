# Batch readiness review — ten new Mode A cases (#137)

Independent readiness review executed 2026-11-02 on `origin/main` at base
commit `9d401df` (tip at review start). Reviewer: Devin agent run for #137
in a fresh session and worktree — a separate session from every
implementation run (#120–#129 were implemented by a mix of Devin and
OpenCode sessions; the operator ruled a separate session satisfies the
independence requirement). This is a quality gate between implementation
and frontier trials, not a trial campaign; no model was run.

Per-case evidence (materials examined, findings, commands, source-access
depth, limitations) lives in each `cases/<slug>/review.md`. This file is
the index and decision matrix.

## Verdict matrix

| Slug | Source | Contract | Grader fairness | Controls (pos/neg/single-defect) | Isolation | Distinctness | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `publication-admission-authority` | PR-316 `BUG_0001`, re-read | pass | pass | 12/12 subtests (2 pos, 8 neg) | clean | pass | **ready** |
| `admission-capacity-lifecycle` | infra PR #98, re-read | pass | pass | 12/12 (2 pos, 8 neg) | clean | pass | **ready** |
| `cross-head-supersession` | PR-316 `BUG_0003`, re-read | pass | pass | 13/13 (2 pos, 9 neg) | clean | pass | **ready** |
| `layered-record-contract-parity` | infra PR-74 `BUG_0002` (C2c); C2a/C2b synthetic | pass | pass | 10/10 (2 pos, 7 neg) | clean | pass | **ready** |
| `review-drain-planning-isolation` | PR-316 `BUG_0004` + dry-run attempt burn | pass | pass | 10/10 (2 pos, 6 neg) | clean | pass | **ready** |
| `failure-disposition-taxonomy` | CW-293/CW-300/CW-306/CW-320, HS-462/HS-488/HS-501 | pass | pass | 11/11 (2 pos, 7 neg) | clean | pass | **ready** |
| `durable-decision-carry-forward` | CW-290/CW-349, HS-459 | pass | pass | 11/11 (2 pos, 7 neg) | clean | pass | **ready** |
| `single-flight-work-admission` | HS-508/HS-381/HS-346 et al., CW-331 | pass | pass | 10/10 (2 pos, 6 neg) | clean | pass | **ready** |
| `protected-record-sweep` | HS-476/HS-433/HS-485/HS-500/HS-503 et al. | pass | pass | 10/10 (2 pos, 6 neg) | clean | pass | **ready** |
| `executor-stage-parity` | HS-445/HS-417/HS-446 et al., CW-250/CW-254 | pass | pass | 11/11 (2 pos, 8 neg) | clean | pass | **ready** |

"Controls" counts are subtests of each case's root regression
(`dist/scripts/lib/<slug>.test.js`): every control is staged on a fresh
workspace, isolation-scanned, installed offline, public-tested, graded
against its declared invariant signature; the pristine starter must fail
by judged behavior and a clean reference replay must be reproducible.

Source legend: `PR-316`/`PR-74` = merged upstream pull requests in the
private repositories, cited as opaque identifiers per
`docs/confidentiality.md`; `CW-*`/`HS-*` and other lettered ids are
opaque incident identifiers, and `dev-*`/`infra-*` labels name
maintainer-local evidence packages that are not tracked here.

## Findings handled in this PR

- **Recorded-identity errors (fixed here).** `validation.md` for
  `layered-record-contract-parity` and `review-drain-planning-isolation`
  recorded workspace tree digests that match no tree the workspace ever
  had on `main` (verified by `git archive` extraction and re-digest at
  `f05cea5`, `9993550` and `c851da6`). Commit `c851da6` wrote incorrect
  values while hardening the cases. Both digests are corrected to the
  value the current bytes hash to; case content is unchanged and
  unaffected.
- **Non-blocking observations.** The `publication-admission-authority`
  grader asserts diagnostic kinds and the report `reason` but not the
  `refused` diagnostic `detail` naming the holder (contract asks for it).
  The #125–#129 cases' `validation.md` files lack the recorded-identities
  block the earlier cases use; current digests are recorded in each
  review.md instead. Suggested uniform adoption in a follow-up — not
  gate-blocking.

## Gate coverage per the issue protocol

- Contract/fidelity audit incl. private-source re-read (issue and PR
  diffs, review comments): per case.
- Positive controls (reference + structurally independent alternative):
  pass all invariants, all ten.
- Aggregate defective + every declared single-defect control: each fails
  its declared behavioral target after a successful public build — not a
  build/import/setup failure — all ten.
- Starter fails all invariants by judged behavior; no-op/blanket-refusal
  postures cannot pass (verified via `disable-all`, `blanket-drop-all`,
  `reclaim-nothing`, `no-verify` and equivalents).
- Deterministic repeated grades: clean reference replay asserted
  reproducible inside every per-case regression.
- Private-material isolation: `npm run check:isolation -- <slug>` clean
  for all ten; the per-case test also scans every staged control.
- Distinctness: pairwise mechanism comparison against the thirteen
  measured cases and the nine other new cases, recorded per review.md;
  the flagged families (publication/authority, durability/decision,
  lifecycle/capacity, record/executor parity) were checked specifically.

## Effect on the corpus

All ten cases promote `draft → ready`. The corpus is now 23 ready cases.
The thirteen previously measured cases, their frozen tasks, graders and
trial results are untouched (`git diff` shows no changes outside the ten
new case directories, the two validation.md digest lines, this index and
README). Frontier trials remain a separately frozen step under #84/#85;
readiness is not admission.
