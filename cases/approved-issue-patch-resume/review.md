# Independent readiness review — 2026-11-04

Independent audit under #241 of the case delivered by #233 and merged
on `main` at `72deee5`. Reviewer: a Devin audit worker running against
the merged tree in a fresh worktree (`issue-241-agent`), independent
of the implementation run. This document records the materials
examined, the independently derived contract, the findings, the fixes
applied and re-verified, and the audit decision. It is not a model
trial and makes no claim about model behavior. The case stays
`"status": "draft"`; readiness promotion is the human gate in
Stage 3 of #241.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `workspace/` (model, ports, throwing `applyPatch.ts` starter,
  public tests)
- `grader/src/index.ts` (scenarios for INV-1..INV-6)
- `controls/` reference, alternative, combined `defective`, and six
  single-defect overlays (`stale-blind`, `noop-shortcut`,
  `blind-rewrite`, `unknown-proceeds`, `preview-writes`, `any-own`)
- `scripts/lib/approved-issue-patch-resume.test.ts`

## Derived contract (agent-visible only)

Derived from `task.md` and the workspace sources before reading the
grader: `applyPatch` resumes a partially applied approved issue patch
— own earlier effects (attributed to `plan.agentId`) are recognized
as `already-done`, third-party post-base changes make the issue
`stale`, an unreadable history window makes the outcome `unknown`
with zero writes, a missing issue is stale; any close event — by any
actor including `plan.agentId` — stales the issue and is never an
unknown window; preview resolves the same status and per-step
outcomes as apply but writes nothing; the report carries exactly one
`StepOutcome` per plan step in order; apply writes in a fixed event
order (`set-body` → `remove-label`).

## Findings and resolution

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| F-1 | major | `task.md` contradicted itself on closure semantics: one clause let an own-agent close count as an unknown window while the resolution order made any close stale. | `task.md` now states unambiguously: a close by any actor, including `plan.agentId`, stales the issue and is never classified as an unknown window. |
| F-2 | major | `steps` arrays were checked with `every()` and could pass vacuously; preview under truncated history did not assert per-step status; `stepsAligned` coverage was incomplete. | `stepsAligned(report, plan())` (exactly one `StepOutcome` per plan step, in order) is wired through resume, staleness, unknown, preview, and apply/replay paths. The truncated-history scenario pins the proven step `already-done` and later steps `unattempted` with zero writes. |
| F-3 | major | Preview + truncated history had no coverage; combined third-party mutation plus truncated history had none; a missing-issue case was absent. | Preview now covers clean (`preview`, per-step `done`), stale (all `unattempted`), and truncated (`unknown`, proven step `already-done`) cases — all with zero writes. Staleness fixtures now include an agent-authored close, a third-party comment under truncated history, and a missing issue. Apply event order (`set-body` → `remove-label`) is asserted. |
| F-4 | minor | `requirements.md`/`validation.md` listed `defective-unknown-proceeds` as failing only INV-4 while the measured signature includes INV-5. | Both documents synchronized to INV-4 + INV-5. |
| F-5 | minor | The regression suite lacked the `assertControlFailureIsJudged` gate used by sibling cases, so a defective that failed via a grader crash rather than judged invariants could pass silently. | The gate was added to the regression test. |

## Control signatures (executed post-fix)

`node --test dist/scripts/lib/approved-issue-patch-resume.test.js` —
12/12 subtests pass after the fixes:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1..INV-6 |
| defective-stale-blind | fail | INV-2, INV-5 |
| defective-noop-shortcut | fail | INV-2 |
| defective-blind-rewrite | fail | INV-1, INV-6 |
| defective-unknown-proceeds | fail | INV-4, INV-5 |
| defective-preview-writes | fail | INV-5 |
| defective-any-own | fail | INV-3 |
| starter | fail | INV-1..INV-6 |

`npm run check:isolation -- approved-issue-patch-resume` — no
findings. Reference and alternative grading replays reproducible.

## Uncovered contract surface

- A comment event whose author is `plan.agentId` is treated as own
  work; mixed own/third-party interleavings deeper than the two
  fixtures are ungraded.
- Events other than comment/close/label/body (e.g. assignee changes)
  are out of scope by design.
- `historyComplete: false` combined with a post-window close is not
  separately exercised beyond the truncation fixtures.

## Novelty / provenance

Incident basis DF-88 / DF-PR-89. Closest neighbors
(`lane-ownership-containment`, `durable-review-state`,
`partial-propose-publication-recovery`) recover ownership or
publication state, not per-step resumption classification against an
attributed event history with a truncated window.

## Decision

**CHANGES_REQUIRED → resolved.** All five findings were fixed in this
worktree and re-verified (regression table 12/12, isolation clean).
Recommended for promotion to `ready` at the Stage 3 human gate.
