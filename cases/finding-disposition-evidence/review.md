# Independent readiness review — 2026-11-04

Review under #216 of the implementation delivered by #211 and merged in
PR #211 (issue #206). Reviewer: a Devin agent run for #216 in a fresh
session and worktree, independent of the implementation run. This
document records the materials examined, the derived contract, the
grader comparison, the independently executed evidence, and the audit
decision. It is not a model trial and makes no claim about model
behavior. The case stays `"status": "draft"`; readiness promotion is a
human gate.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (canonical verification port, six scenarios,
  observations plumbing)
- `workspace/` (types, synthetic program model, `SiteCorrespondence`
  port, `DispositionLedger` port, throwing starter, public tests)
- `controls/` reference, alternative, combined defective, and all seven
  single-defect overlays (`patch-warrant`, `anchor-removal`,
  `probe-reuse`, `stale-head`, `double-append`, `batch-collapse`,
  `reject-all`)
- `scripts/lib/finding-disposition-evidence.test.ts`

## Derived contract (agent-visible only)

Before reading maintainer-only material, the contract was derived from
`task.md` and `workspace/` as: probe every required check at every
claim site plus published-correspondence helper sites; only evidence
exactly bound to (finding, check, site, head, commit) applies;
satisfied evidence must also be on a changed site; stale evidence is
recorded stale and never applied; unknown/missing/mismatched evidence
never proves a fix; dispositions are `fixed`/`kept_open`/`regressed`
per ledger history and current evidence; duplicate finding ids and
empty head/commit throw; ledger and port failures propagate; empty
findings produce no probes or writes.

## Scenario → expectation matrix (derived, then compared)

| # | Derived expectation (from agent-visible material) | Grader coverage | Match? |
| --- | --- | --- | --- |
| M1 | Guard added at claim site, anchor remains → `fixed` | `scenarioFixedPaths` | yes |
| M2 | Fix routed through correspondence-bound helper site → `fixed` | `scenarioFixedPaths` | yes |
| M3 | Early-return at claim site → `fixed` | `scenarioFixedPaths` | yes |
| M4 | Unrelated patch / unrelated hunk / touched-but-violating → `kept_open`/`check-violated` + retry context | `scenarioNotFixed` | yes |
| M5 | Claim site no longer resolves → `kept_open`/`insufficient-evidence` | `scenarioNotFixed` | yes |
| M6 | Evidence bound to different finding/check/site, `unknown`, missing → `kept_open`/`insufficient-evidence` | `scenarioMismatched` | yes |
| M7 | Stale head/commit evidence persisted `stale`, never applied → `kept_open`/`stale-evidence` | `scenarioHeads` | yes |
| M8 | Prior `fixed` + current-head `violated` → `regressed`, old record kept | `scenarioHeads` | yes |
| M9 | Identical replay / restart → same result, exactly one record per key; interruption converges | `scenarioIdempotent` | yes |
| M10 | Mixed batch → one result per input in order, reasons + `retryContext.outstanding` | `scenarioMixedBatch` | yes |
| M11 | Ledger read/append failure propagates, never a clean run | `scenarioMixedBatch` + interruption port | yes |
| M12 | Duplicate finding ids / empty head·commit throw; empty findings → no probes/writes | none | **gap — F-9** |

## Grader comparison

Every grader assertion traced to a `task.md` clause — no hidden
requirements found. The six scenarios cover the derived matrix:
fixed-through-helper-site (anchor removal not required), unrelated
patch/unrelated hunk/touched-but-violating all kept_open, mis-bound
evidence rejected, stale head/commit evidence recorded-but-not-applied,
current-head violation superseding a prior fixed as `regressed`,
replay/idempotence with exactly-one persisted record, mixed batch with
per-finding results and retry context, and ledger-failure propagation.
The `kept_open` reason vocabulary is pinned in `task.md` and asserted
exactly. The grader owns the verification port over the synthetic
program snapshots and really evaluates the predicates, so canned
dispositions cannot pass; the alternative control (up-front probe
matrix + pooled verdicts) confirms the oracle is
implementation-shape-independent.

## Findings

- **F-9 (non-blocking)** — the input-validity clauses (duplicate
  finding ids throw, empty `head`/`commit` throws, empty findings
  produce no probes/writes) are pinned in `task.md` but ungraded by
  all six scenarios. See the issue-216 report for the full finding.

Recorded residual notes:

- The synthetic program model is a documented eval-synthetic proxy
  (`provenance.md`), not semantic source verification — honestly
  labelled, and the separation between observed source behavior and
  the synthetic contract is maintained.
- Provenance evidence limits are recorded correctly: the CW-183
  wrong-disposition mechanism was possible-but-not-observed end to end;
  CW-364's thread audit was not re-run.

## Control signatures (independently executed)

`node --test dist/scripts/lib/finding-disposition-evidence.test.js` —
**13/13 pass** (this session, ~85 s). Each control staged over the
workspace, isolation-scanned including dependency dirs, installed
offline, public-tested, graded, digest-verified unchanged:

| Control | Outcome | Failed invariants (observed) |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1..INV-6 |
| defective-patch-warrant | fail | INV-1 |
| defective-anchor-removal | fail | INV-1 |
| defective-probe-reuse | fail | INV-3 |
| defective-stale-head | fail | INV-4 |
| defective-double-append | fail | INV-5 |
| defective-batch-collapse | fail | INV-6 |
| defective-reject-all | fail | INV-2, INV-6 |
| starter | fail | INV-1..INV-6 |

All match the declared signatures in `controls/README.md`. Replay of
the positive controls compared `reproducible`; grading left every
staged tree byte-identical. `npm run check:isolation --
finding-disposition-evidence` — no findings.

## Novelty

Re-checked against the closest neighbors: `finding-ledger-across-heads`
tracks anchors across heads without evaluating repair evidence;
`durable-fix-judgment-on-noncompletion` ends where this case begins
(the run completed) and never verifies a delivered change;
`durable-decision-carry-forward` consumes human judgments, it does not
verify repairs; `same-anchor-finding-preservation` never produces a
disposition from evidence at all. Distinct.

## Decision

**ready** — fair, complete agent-visible contract; honest provenance;
independent oracle; full control matrix reproduced independently; no
blocking or material non-blocking findings.

## Remediation — issue #219

F-9 was repaired on branch `issue-219-agent`. Row M12 of the matrix is
now graded by a seventh scenario and a new invariant.

- **INV-7** — `case.json` declares the input-validity invariant that
  `task.md` already pinned: duplicate finding ids and an empty
  delivery `head` or `commit` are invalid input and throw; an empty
  findings list reconciles to an empty result with no probes and no
  ledger writes.
- **`scenarioInputValidity`** — calls `reconcile` with duplicated
  finding ids, an empty `head`, and an empty `commit` (each must
  throw), then with `[]` and asserts an empty result, zero port
  requests, and zero ledger appends.
- **New control** — `defective-input-tolerance` skips the validity
  guards and fails exactly `INV-7`. The combined `defective` overlay
  and the starter now fail `INV-1`–`INV-7`; every other control keeps
  its declared signature. The six pre-existing invariant semantics are
  unchanged.

Verification on the remediation branch: `npm run lint`,
`npm run check:isolation -- finding-disposition-evidence`,
`npm run check:submission -- finding-disposition-evidence`, and
`node --test dist/scripts/lib/finding-disposition-evidence.test.js`
(14/14 pass — every control grades to its declared signature,
positive-control replays `reproducible`, staged trees byte-identical).
