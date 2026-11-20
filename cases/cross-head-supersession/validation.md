# Authoring validation — 2026-11-02

Offline synthetic checks for #122, not model trials or an independent source
review. Case status is `draft`; the independent readiness review is a separate
later gate and is not claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | 338 tests pass; `check:workspaces` reports 16/16 workspaces ok including this slug |
| `node --test dist/scripts/lib/cross-head-supersession.test.js` | 14/14 subtests pass: every control public-builds, reference and alternative pass all seven invariants, each defect fails its named target, starter fails INV-1..INV-7 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run seed:cache -- cross-head-supersession` | workspace and grader dependencies seeded |
| `npm run check:isolation -- cross-head-supersession` | no findings |
| Public build/import/component tests for all controls | pass, including every negative control and pristine starter; compile/import failures cannot masquerade as the targeted defect |
| `git diff --check` | pass |

The grader owns hand-worked literal commit/enqueue/drain scripts and compares
each drain's journal and the ordered publish calls against expectations. It
never imports a reference solution. Invariant groups are full-trace
conformance checks; several failed groups from one defect are not several
independent model failures.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:625b2273c28e2384249cfb6aef275f43d73afecf15869e2f2e240da8c8ab5cdb` |
| workspace source tree | `sha256:d82444895fbdff7142c3246c118d7fc12e5ef3bda6eb8b4d15e0e1ca41a48d25` |
| grader source tree | `sha256:7e73434b9ded69f7ebef276c40afe660a3aad389f8ab1c4320a29bf75f8501d9` |

Tree digests use the existing runner's sorted path/content/mode algorithm over
the clean source tree (dependencies and build output excluded). Temporary raw
grades and stages are not tracked. The root regression recreates the judgments
from source with no model/API call.

## Remaining gate

The separate independent readiness review — source fidelity, the recorded
complete/degraded authority policy and expert relevance review, plus
contract/solution/control/grader inspection — is not claimed complete here.
Until it approves, the case stays draft and is not eligible for a frozen
measurement plan. No model failure is promised; solved/invalid outcomes must
remain in the record.
