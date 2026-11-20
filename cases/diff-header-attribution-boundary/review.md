# Independent readiness review — 2026-11-04

Independent audit under #241 of the case delivered by #230 and merged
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
- `workspace/` (`model.ts`, `ports.ts`, throwing `patch.ts` starter,
  public tests)
- `grader/src/index.ts` (6 scenarios, INV-1..INV-6)
- `controls/` reference, alternative, combined `defective`, and six
  single-defect overlays (`cred-blind`, `count-blind`,
  `loose-fixture`, `partial-write`, `split-brain`, `tolerant-tail`)
- `scripts/lib/diff-header-attribution-boundary.test.ts`

## Derived contract (agent-visible only)

Derived from `task.md` and the workspace sources before reading the
grader: a strict single-pass unified-diff parser — one or more file
sections of `diff --git a/<old> b/<new>` headers, optional extended
headers, then either a metadata-only rename (both `rename from` and
`rename to`) or `---`/`+++` markers plus counted hunks; inside a
hunk's declared line budget every line is content regardless of how
structural it looks; kind is `create`/`delete`/`rename`/`modify` from
the markers and the declared rename pair; a delete takes its path
from the `--- a/` side; attribution is `attributionOf` — a fixture
root in the first segment only; a production file that adds
credential-bearing lines is refused `production-credential`;
refusal and malformed input (`PatchSyntaxError`) are atomic —
capture and verify must never disagree and a refused or malformed
patch writes nothing.

## Findings and resolution

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| F-1 | major | Undocumented delete-kind exemption: every control (reference, alternative, all defectives) computed `kind !== "delete" && added.some(isCredentialLine)`, so a `delete` section carrying credential-bearing added lines was accepted — against the task text, which names no kind exemption. | Exemption removed from all eight controls and the alternative; `task.md` now states explicitly that kind is no exemption; new grader fixture `P_DELETE_CRED` (INV-2) pins refusal for a delete section carrying `+API_KEY=…`. |
| F-2 | major | Atomic refusal was exercised only in clean-then-credential order (`P_MULTI_CRED`); a submission that wrote earlier files before judging a later refusal would slip past in one ordering. | `P_CRED_THEN_CLEAN` added to `scenarioCredentials` (INV-2): credential section first, clean production section second, still zero writes. |
| F-3 | minor | `isFixturePath` treated `fixtures/` (root + trailing slash, nothing under it) as fixture-attributed although the documented rule requires a non-empty remainder under the root. | `isFixturePath` now requires a non-empty remainder; `task.md` pins the trailing-slash case as `production`; `P_TRAILING_ROOT` added to `scenarioFixture` (INV-3). |
| F-4 | minor | The rename/copy kind semantics were unpinned: reference keyed `rename` on `rename to` alone, the alternative on either header, and `copy from`/`copy to` were undocumented for kind purposes. | Pinned uniformly: `rename` requires both `rename from` and `rename to`; copy headers do not affect kind. All nine controls updated; `task.md` amended; `P_KIND_EDGE` added to `scenarioGrammar` (INV-6) and `M_RENAME_ONE_SIDE_TO` to the malformed battery (INV-5). |
| F-5 | minor | The provenance dedup table listed 37 cases and predated the five new cases. | Regenerated against the current 42-case `cases/` tree; rows added for `approved-issue-patch-resume`, `durable-profile-recovery-consumption`, `local-certified-repair-retry`, `updater-membership-rollback`. |

## Control signatures (executed post-fix)

`node --test dist/scripts/lib/diff-header-attribution-boundary.test.js`
— 12/12 subtests pass after the fixes; signatures unchanged:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1, INV-2, INV-4 |
| defective-cred-blind | fail | INV-2, INV-3 |
| defective-loose-fixture | fail | INV-3 |
| defective-split-brain | fail | INV-1, INV-2, INV-4 |
| defective-partial-write | fail | INV-2, INV-4, INV-5 |
| defective-tolerant-tail | fail | INV-5 |
| defective-count-blind | fail | INV-5 |
| starter | fail | INV-1..INV-6 |

`npm run check:isolation -- diff-header-attribution-boundary` — no
findings. Reference grading replays `reproducible`.

## Uncovered contract surface

- Pathological quoting/escaping in `diff --git` paths (the grammar
  admits only `\S+` paths — pinned, untested for adversarial forms
  beyond the grammar).
- Multiple `rename from`/`rename to` declarations in one section:
  last-one-wins is implied by the reference but not graded.
- A hunk line beginning with a byte outside `{ ,+,-,\}` is covered;
  non-UTF8 input is out of scope (input is `string`).

## Novelty / provenance

Incident basis CW-366 / CW-PR-367; the dedup audit now covers all 41
sibling cases — closest neighbors (`restricted-content-export`,
`shared-bus-attribution-supervision`, `workflow-path-authority-conflict`)
operate on different attribution axes and do not cover a counted-hunk
grammar deciding per-line file attribution. Provenance records the
quarantine/retention thread as explicitly out of scope.

## Decision

**CHANGES_REQUIRED → resolved.** All five findings were fixed in this
worktree and re-verified (regression table 12/12, isolation clean).
Recommended for promotion to `ready` at the Stage 3 human gate.
