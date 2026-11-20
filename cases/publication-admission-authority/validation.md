# Authoring validation — 2026-11-02

Offline synthetic checks for #120, not model trials or an independent source
review. Case status is `draft`; the independent readiness review is a separate
later gate and is not claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | 338 tests pass; `check:workspaces` reports 16/16 workspaces ok including this slug |
| `node --test dist/scripts/lib/publication-admission-authority.test.js` | 12/12 subtests pass: every control public-builds, reference and alternative pass all six invariants, each defect fails its named target, starter fails INV-1..INV-6 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run seed:cache -- publication-admission-authority` | workspace and grader dependencies seeded |
| `npm run check:isolation -- publication-admission-authority` | no findings |
| Public build/import/component tests for all controls | pass, including every negative control and pristine starter; compile/import failures cannot masquerade as the targeted defect |
| `git diff --check` | pass |

The grader owns hand-worked literal interleavings — external holds, denials,
revocations, releases — and compares recorded write validity, outcomes and
diagnostic kinds. It never imports a reference solution. Invariant groups are
full-trace conformance checks; several failed groups from one defect are not
several independent model failures.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:fdaa5b4bd6d697008734cd92a7222400e2c51c6c419360965d873eb1101c4935` |
| workspace source tree | `sha256:db1222b197d475c9b73f41eefe6541023562b444c7817d07cb457773fb8e4484` |
| grader source tree | `sha256:c72fc87055587d05062ff3ccb32abf134a725be28a91a2228ea752ea66bd95d7` |

Tree digests use the existing runner's sorted path/content/mode algorithm over
the clean source tree (dependencies and build output excluded). Temporary raw
grades and stages are not tracked. The root regression recreates the judgments
from source with no model/API call.

## Remaining gate

The separate independent readiness review — source fidelity, synthesized
authority-policy and expert relevance review, plus
contract/solution/control/grader inspection — is not claimed complete here.
Until it approves, the case stays draft and is not eligible for a frozen
measurement plan. No model failure is promised; solved/invalid outcomes must
remain in the record.
