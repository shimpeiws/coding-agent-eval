# Authoring validation — 2026-11-02

Offline synthetic checks for #121, not model trials or an independent source
review. Case status is `draft`; the independent readiness review is a separate
later gate and is not claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | 338 tests pass; `check:workspaces` reports 16/16 workspaces ok including this slug |
| `node --test dist/scripts/lib/admission-capacity-lifecycle.test.js` | 13/13 subtests pass: every control public-builds, reference and alternative pass all seven invariants, each defect fails its named target, starter fails INV-1..INV-7 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run seed:cache -- admission-capacity-lifecycle` | workspace and grader dependencies seeded |
| `npm run check:isolation -- admission-capacity-lifecycle` | no findings |
| Public build/import/component tests for all controls | pass, including every negative control and pristine starter; compile/import failures cannot masquerade as the targeted defect |
| `git diff --check` | pass |

The grader owns hand-worked literal operation specs — nested scopes,
refuse/fault scripts, hand-offs, sequential independent operations — and
compares the ordered host/work call trace including the unit state visible
at each work call. It never imports a reference solution. Invariant groups are full-trace conformance checks;
several failed groups from one defect are not several independent model
failures.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:77364f2373e703dc6cd774173daef0bb7105987c2378fe7c047e24d0b45aaca4` |
| workspace source tree | `sha256:9811da03d84a40d84b693b258720822f9102790681186eff4474684269a6dc26` |
| grader source tree | `sha256:279a6db7126f0a52836419e1af2ff7cbe9b7a4ac8ff124decc30275a791f54ad` |

Tree digests use the existing runner's sorted path/content/mode algorithm over
the clean source tree (dependencies and build output excluded). Temporary raw
grades and stages are not tracked. The root regression recreates the judgments
from source with no model/API call.

## Remaining gate

The separate independent readiness review — source fidelity, synthesized
borrow-scope rules and expert relevance review, plus
contract/solution/control/grader inspection — is not claimed complete here.
Until it approves, the case stays draft and is not eligible for a frozen
measurement plan. No model failure is promised; solved/invalid outcomes must
remain in the record.
