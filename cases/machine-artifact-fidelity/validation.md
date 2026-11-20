# Authoring validation — 2026-11-01

Synthetic offline authoring checks for #92. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status was `draft` at this date; the 2026-11-02 review
gate below promoted it to `ready`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | 271 passed, one existing permission-dependent test skipped; no failures; all eleven case workspaces install, build and pass their public tests |
| `node --test dist/scripts/lib/machine-artifact-fidelity.test.js` (also included in root suite) | pass: ten control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- machine-artifact-fidelity` | workspace and grader cache seeded |
| `npm run check:isolation -- machine-artifact-fidelity` | no findings |
| `npm run check:workspaces -- machine-artifact-fidelity` | install, build and public component tests pass |
| Reference and alternative public tests | both pass in fresh staged workspaces |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-6 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all six invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged; private probes verify within-call and cross-call byte ownership |
| `git diff --check` | pass |

The final fixture set includes eight literal original hex/digest/audit triples.
The grader presents them as nonzero-offset views with padding that is outside
the artifact. It reuses an artifact id across different originals and policies.
No grader or control files are copied into a prepared agent workspace.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new identities
before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:d5c82a702bba76a730c329bb699b579463aaa5152ca6a78620e362ce16e15d5a` |
| workspace source tree | `sha256:844c2896e0344b11ea701b0bebfc95dc5264193c3c4c9535cb9742e20c8b345d` |
| grader source tree | `sha256:5480f7b1d7a24def2937f87ff1835c76a2941fd4e81899fc57826046ccab9471` |

Tree digests use the existing runner's sorted path/content/mode algorithm.
Private raw grade reports and temporary stages remain outside tracked content;
repeat the root regression to regenerate their judgments without any model call.

## Still required

An independent author must review source fidelity, expert relevance, task,
reference, alternative, every control and the requirement map. No such review
is claimed here. Only after that gate may the case become ready for #84's
frozen two-configuration, three-judged-trials-each follow-up. Solved or invalid
results must be retained; no observed failure is promised.

_Superseded: the review gate below satisfied this requirement on 2026-11-02._

## Review gate — 2026-11-02 (#97)

The independent review is recorded in `review.md`; its decision is `ready`.
Executed 2026-11-02 in worktree `issue-97-agent` (Node 24). The regression,
isolation, seeding and fixture checks ran on base `a9aa656`, whose
task/workspace/grader bytes are identical to the promotion commit (recorded
identities, last row). The controls gate and `npm test` ran on the promotion
tree after the status flip — `npm run controls` skips `draft` cases:

| Command / check | Observed outcome |
| --- | --- |
| `node --test dist/scripts/lib/machine-artifact-fidelity.test.js` | 11/11 subtests pass: exact defect signatures, both correct designs pass all invariants, starter fails INV-1..INV-6 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run check:isolation -- machine-artifact-fidelity` | no findings (source workspace) |
| `npm run prepare:case -- machine-artifact-fidelity --out <dir>` then `npm run check:isolation -- machine-artifact-fidelity --dir <dir>/repo` | prepared workspace contains no grader, control or provenance material; no findings |
| Independent fixture re-derivation | all 8 literal hex/digest/audit triples recomputed from `task.md` only; exact |
| `npm run seed:cache -- machine-artifact-fidelity` | workspace and grader cache seeded |
| `npm run controls -- machine-artifact-fidelity` | reference, alternative and all declared defects grade their expected outcomes through the now-active gate |
| Recorded identities | unchanged: `sha256:d5c82a70…` (task.md), `sha256:844c2896…` (workspace), `sha256:5480f7b1…` (grader); the review changed no task/workspace/grader bytes |

The review made no task, workspace, grader or control changes, so the
identities recorded above remain current and no re-freeze is required before
#84's separately frozen measurement plan. The human author's confirmation of
source fidelity is recorded as a residual limit in `review.md`, not obtained.
