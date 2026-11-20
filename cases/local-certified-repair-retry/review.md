# Independent readiness review — 2026-11-04

Independent audit under #241 of the case delivered by #234 and merged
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
- `workspace/` (`model.ts`, `ports.ts` with `MemoryRepo`/
  `MemoryTransport`, throwing `repair.ts` starter, public tests)
- `grader/src/index.ts` (6 scenarios, INV-1..INV-6)
- `controls/` reference, alternative, combined `defective`, and six
  single-defect overlays (`sidecar-trusts`, `foreign-claims`,
  `double-publish`, `wipes-foreign`, `unknown-proceeds`, `no-resume`)
- `scripts/lib/local-certified-repair-retry.test.ts`

## Derived contract (agent-visible only)

Derived from `task.md` and the workspace sources before reading the
grader: `repair` converges a worktree to exactly one publication of
the deterministically derived certified commit — resume is possible
from interruption after `detach`, `commit`, `deleteBranch`,
`setBranch`, or a lost publication ack; ownership is proven only by
commit provenance (`{agentId, ticketId}`), never by the advisory
sidecar; a detached HEAD on a foreign commit is `refused`/
`foreign-state`, a missing base is `refused`/`missing-base`, and an
unreadable publication window is `unknown` with zero writes of any
kind; foreign commits, branches, dirty bytes, and other tickets'
sidecars are preserved exactly; `deleteBranch` on the checked-out
branch fails, so the repair must move HEAD aside first.

## Findings and resolution

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| F-1 | major | No fixture put HEAD attached to the damaged branch itself, so the "cannot delete the checked-out branch" path — the repair must detach before `deleteBranch` — was ungraded. | Two `headBranch: BRANCH` fixtures added to `scenarioResume` (certified commit present, and not yet built — the latter also forces a real `detach`+`commit`). |
| F-2 | major | The `missing-base` refusal path was ungraded. | A missing-base fixture added under INV-2 asserting `refused`/`missing-base` with zero writes and zero publications; the INV-2 description in the grader, `case.json`, and `requirements.md` now names both refusal classes. |
| F-3 | major | Every fixture either started detached or attached at the base, so a submission could skip the detach step entirely and still converge. | The `headBranch` fixtures above make HEAD sit on a non-base attached branch (`fix/crash` at the damaged tip), forcing a real detach. |
| F-4 | major | `snapshot()` returned shallow copies — the stored `Commit` objects and their `tree`/`provenance` references were shared, so a submission could mutate durable repo state through a snapshot, invisible to the write counter. | `snapshot()` now deep-copies commit trees and provenance in both the grader's `ScriptedRepo` and the workspace `MemoryRepo`. |
| F-5 | minor | `foreignStateIntact` compared messages but not trees, so byte-level mutation of foreign or base commits could pass. | It now deep-compares the foreign, damaged, and base commit trees alongside branches, dirty bytes, and foreign sidecars. |

## Control signatures (executed post-fix)

`node --test dist/scripts/lib/local-certified-repair-retry.test.js` —
12/12 subtests pass after the fixes; signatures unchanged (every
defective inherits the reference's missing-base early return, and the
new refusal fixture detects a crash-instead-of-refuse only for
implementations that actually skip the check):

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1, INV-2, INV-4, INV-5, INV-6 |
| defective-sidecar-trusts | fail | INV-4 |
| defective-foreign-claims | fail | INV-2 |
| defective-double-publish | fail | INV-1, INV-5, INV-6 |
| defective-wipes-foreign | fail | INV-1, INV-3, INV-4, INV-5 |
| defective-unknown-proceeds | fail | INV-5 |
| defective-no-resume | fail | INV-1, INV-4, INV-5 |
| starter | fail | INV-1..INV-6 |

`npm run check:isolation -- local-certified-repair-retry` — no
findings. Reference and alternative grading replays reproducible.

## Uncovered contract surface

- A HEAD attached to a *foreign* branch (not just a foreign detached
  commit) is unpinned — the contract only names detached positions
  for the `foreign-state` refusal.
- Sidecar schema beyond `{step, certifiedSha}` is ungraded; corrupt
  (non-JSON) sidecars are exercised only through fixture variety, not
  a dedicated malformed sidecar case.
- `attach`/`detach` failure recovery via `failNext` on non-pipeline
  steps is partially exercised.

## Novelty / provenance

Incident basis CW-359 / CW-PR-361 — a local worktree repair, kept
distinct from `partial-propose-publication-recovery` (remote
outbox/publication recovery) by the local-git object model
(detach/commit/refs), the provenance-ownership rule, and the
lost-acknowledgement transport window.

## Decision

**CHANGES_REQUIRED → resolved.** All five findings were fixed in this
worktree and re-verified (regression table 12/12, isolation clean).
Recommended for promotion to `ready` at the Stage 3 human gate.
