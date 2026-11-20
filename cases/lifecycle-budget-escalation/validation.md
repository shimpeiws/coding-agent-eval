# Authoring validation — 2026-11-01

Offline synthetic checks for #91, not model trials or an independent source
review. Case status was `draft` at this date, with review/readiness tracked
in #98; the 2026-11-02 review gate below promoted it to `ready`.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | 284 passed, one existing permission-dependent test skipped; no failures; all twelve case workspaces install/build/public-test successfully |
| `node --test dist/scripts/lib/lifecycle-budget-escalation.test.js` (also in root suite) | twelve control/starter subtests plus parent pass; both correct designs pass all seven invariants, each defect fails its named target, starter fails all seven |
| `npm run seed:cache -- lifecycle-budget-escalation` | workspace and grader dependencies seeded |
| `npm run check:isolation -- lifecycle-budget-escalation` | no findings |
| `npm run check:workspaces -- lifecycle-budget-escalation` | install, build, public component tests pass |
| Public build/import/component tests for all controls | pass, including every negative control and pristine starter; compile/import failures cannot masquerade as the targeted defect |
| Clean reference replay | two independent grading copies agree on outcome and all invariant results |
| Input/run isolation | every stage is fresh; grading leaves submission and workspace/grader source identities unchanged; every literal trace owns cloned policy/receipts; repeated calls use fresh lifecycle/clock ownership |
| `git diff --check` | pass |

The grader owns twenty hand-worked literal event traces with explicit absolute
deadlines, callback contexts, stop outcomes, elapsed time and charges. It never
imports a reference solution. Group tags are full-trace conformance checks;
several failed groups from one defect are not several independent model failures.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:060a7d37020e541ab611aff5a60e55665586fc1ed6668034615b28c7819fedb2` |
| workspace source tree | `sha256:8633af83d404af733300c9b43a2e3e9c54dc426f95675df7a735f2fdb6d3e3fa` |
| grader source tree | `sha256:3644925ca21f672d06441f8cf026124e20fd0308c8e5c3a230f17adec0d58739` |

Tree digests use the existing runner's sorted path/content/mode algorithm.
Temporary raw grades and stages are not tracked. The root regression recreates
the judgments from source with no model/API call.

## Remaining gate

#98 owns independent source fidelity, synthesized charging-rule and expert
relevance review, plus contract/solution/control/grader inspection. None is
claimed complete here. Until approval the case stays draft and is not eligible
for #84's separately frozen three-judged-trials-per-configuration follow-up.
No model failure is promised; solved/invalid outcomes must remain in the record.

_Superseded: the review gate below satisfied this requirement on 2026-11-02._

## Review gate — 2026-11-02 (#98)

The independent review is recorded in `review.md`; its decision is `ready`.
Executed 2026-11-02 in worktree `issue-97-agent` (Node 24). The regression,
isolation, seeding and fixture checks ran on base `a9aa656`, whose
task/workspace/grader bytes are identical to the promotion commit (recorded
identities, last row). The controls gate and `npm test` ran on the promotion
tree after the status flip — `npm run controls` skips `draft` cases:

| Command / check | Observed outcome |
| --- | --- |
| `node --test dist/scripts/lib/lifecycle-budget-escalation.test.js` | 13/13 subtests pass: every control public-builds, both correct designs pass all seven invariants, each defect fails its named target, starter fails INV-1..INV-7 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run check:isolation -- lifecycle-budget-escalation` | no findings (source workspace) |
| `npm run prepare:case -- lifecycle-budget-escalation --out <dir>` then `npm run check:isolation -- lifecycle-budget-escalation --dir <dir>/repo` | prepared workspace contains no grader, control or provenance material; no findings |
| Independent trace re-derivation | all 20 literal traces re-simulated from `task.md` only; every expected report and context list exact |
| `npm run seed:cache -- lifecycle-budget-escalation` | workspace and grader cache seeded |
| `npm run controls -- lifecycle-budget-escalation` | reference, alternative and all declared defects grade their expected outcomes through the now-active gate |
| Recorded identities | unchanged: `sha256:060a7d37…` (task.md), `sha256:8633af83…` (workspace), `sha256:3644925c…` (grader); the review changed no task/workspace/grader bytes |

The review made no task, workspace, grader or control changes, so the
identities recorded above remain current and no re-freeze is required before
#84's separately frozen measurement plan. Full-trace invariant groups remain
downstream observations, not independent causal failures. The human author's
confirmation is recorded as a residual limit in `review.md`, not obtained.
