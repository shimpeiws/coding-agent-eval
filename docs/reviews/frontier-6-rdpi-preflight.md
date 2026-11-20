# frontier-6-rdpi preflight — contract fairness decision and grader recheck

Independent preflight for issue #173, performed 2026-11-03 on branch
`issue-173-agent` (base commit `d191db1`) before any launch. Reviewer: a
Devin agent session that did not run frontier-60 and did not author the
case. This document records the READY/BLOCKED decision the issue requires
*before* paying for trials. It makes no claim about model behavior and no
claim about the five frontier-60 failures, whose evidence is unavailable
(#170).

## Scope

- Model-visible contract read fresh: `cases/review-drain-planning-isolation/task.md`
  (`sha256:2ab31da2…`, byte-identical to the value pinned in
  `experiments/frontier-60.plan.json`).
- Prior independent audit read: `docs/reviews/frontier-60-inv7-independent-audit.md`
  (#142 / PR #143) — its provisional judgment and its "required to unblock"
  list were inputs, not verdicts adopted by reference.
- Frozen identities rechecked: `case_tree_digest sha256:141d2ce2…`,
  `grader_tree_digest sha256:c78c26b1…` — all three digests equal the
  frontier-60 pinning, so the case under test is the identical frozen
  version the five old slots ran against.

## The contract question

The issue asks whether the terminal-state postcondition **unambiguously
requires `stopped` on the `maxAttempts`-th refused publish** despite the
`commit()` bullet ordering. The two competing interpretations:

1. **Postcondition-first.** The Job obligations paragraph is definitional:
   "a job whose remote obligation is undischarged after `maxAttempts`
   publish attempts is `stopped`". Once the `maxAttempts`-th refused
   publish completes, the condition holds, so the job *is* `stopped` at the
   end of that same `commit()` — `stopped` is a state definition, not a
   scheduled transition.
2. **Literal step-order.** The commit bullet checks "if its attempt budget
   is exhausted, mark it `stopped`" *before* "otherwise publish once …
   keep the job `open` for a later commit's retry". Read as a strict
   once-per-commit procedure, the exhaustion check precedes the last
   publish, so the job stays `open` through the `maxAttempts`-th commit and
   turns `stopped` only on a subsequent one.

### Decision: READY — the postcondition unambiguously requires `stopped`

Reasoning, stated independently of the earlier audit:

- The Job obligations paragraph is the normative definition section; the
  commit bullet is the procedure description. Where a definitional
  postcondition and a procedural bullet appear to conflict, the definition
  governs — the bullet enumerates what a commit *does*, not which states a
  job *may* remain in.
- Reading 2 leaves the job in a state the contract does not define: `open`
  with `attempts == maxAttempts` and an undischarged remote obligation. The
  contract defines exactly three states and names `stopped` for precisely
  this condition.
- The "for a later commit's retry" phrase actively contradicts reading 2
  in this scenario: after the last allowed attempt there is no later
  retry — `stopped` jobs never retry and no further attempt is permitted.
  Keeping the job `open` "for a later commit's retry" that can never
  happen is not a faithful reading.
- Under reading 2, whether the terminal state is ever observed depends on
  the caller issuing an extra `commit()` the contract does not require.
  The postcondition must hold of the system, not of the test harness's
  generosity.

**Disclosed caveat (kept, not resolved away):** the bullet ordering is
plausibly *inviting* to reading 2 — two independent runtimes converged on
it in frontier-60. That is a contract-clarity observation worth carrying
into the admission analysis, not evidence the contract is unfair: an
evaluation case may legitimately test whether an implementation follows
the stated postcondition rather than a superficially-suggested procedure.
The grader's INV-7 drive (one attempt per `commit()`, `stopped` on the
commit that exhausts the budget) matches the definitional sentence.

## Grader recheck against controls — executed 2026-11-03

`npm run controls -- review-drain-planning-isolation` on the frozen tree
(sealed `.eval-cache/npm` seeded first — first run failed
`environment_error` before seeding, which is a maintainer-side bootstrap
step, not a grader defect):

| Control | Expected | Observed |
| --- | --- | --- |
| reference (JSON snapshot, settle-in-plan) | pass | pass |
| alternative (append-only journal, pure planner) | pass | pass |
| defective (combined C4a+C4b) | fail | fail |
| defective-attempt-in-plan | fail | fail |
| defective-settle-on-marker | fail | fail |
| defective-publish-in-plan | fail | fail |
| defective-block-local | fail | fail |
| defective-blind-repost | fail | fail |

**Third correct implementation (new in this review):** a per-job state-file
store (`workDir/jobs/<id>.json`) with a purely effect-free planner and
commit-only settlement — structurally distinct from both the reference's
single-JSON-snapshot-plus-settle-in-plan and the alternative's
append-only journal. Graded through the same public `createDrain(deps)`
entry: **pass on all seven invariants**
(`out/grade-review-drain-planning-isolation-20261102T223154194Z.json`).
Three independent correct designs now pass; every targeted defect fails.

`npm run check:isolation -- review-drain-planning-isolation`: no findings —
the agent-visible workspace carries no maintainer-only material.

## Distinctness and traceability

- Distinct from the two #85-admitted cases: `bound-verification-profile`
  grades evidence/verify-ordering inside one pass; `durable-review-state`
  grades durable review bookkeeping. This case grades *which pass may
  perform which effect* (plan/commit effect authority) plus the
  attempt-budget terminal boundary — the axis is new to the corpus, and
  the admitted cases have no `plan()`/`commit()` split to express it.
- Traceable to upstream incident `PR-316` (mechanisms C4a/C4b per
  `provenance.md`; C4a observed, C4b code-read — disclosed).
- Not a replay or recovery of frontier-60: new experiment id
  `frontier-6-rdpi`, new slot ids `frontier-6-rdpi/…`, fresh submissions
  only. The old five failures' evidence is unavailable (#170) and this
  batch makes no claim about them.

## Decision

**READY.** The public contract is defensible; the frozen grader
discriminates the targeted defects while accepting three structurally
independent correct designs; the case version is identical to the
frontier-60 pinning. Trials may proceed under
`experiments/frontier-6-rdpi.config.json` (six predeclared slots).
