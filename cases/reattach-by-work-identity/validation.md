# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #152. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| `node --test dist/scripts/lib/reattach-by-work-identity.test.js` | pass: eleven control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- reattach-by-work-identity` | workspace and grader cache seeded |
| `npm run check:isolation -- reattach-by-work-identity` | no findings |
| `npm run check:workspaces -- reattach-by-work-identity` | install, build and public component tests pass |
| Public build and tests in every control stage | install, build and public component tests pass for the reference, alternative, every defective control and the starter — run with `NODE_TEST_CONTEXT` stripped so the nested `node --test` inside `npm test` actually executes the staged files rather than skipping them |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-5 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all five invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal card ledgers, run registries and audit
journals across process-lifetime spawns: a pending card under `group-003`
whose only matching run carries a `group-001` slug and is attached by
issue-set coverage (the incident shape), a slug-matching run doing
different work that is never bound and yields exactly one launch, a run
whose bound PR's closing list proves the work when its own issue list is
partial, a completed run that is not a candidate, an idempotent
re-reattach inside a lifetime and across a restart, blocked/completed/
unknown card refusals, candidate selection among competing runs, and
audit-journal fidelity across every one of those decisions. No grader or
control files are copied into a prepared agent workspace.

The driver instantiates grader-owned canonical durable fakes
(`grader/src/fakes.ts`) and injects them into the submission's
`createReattacher`, importing only that entry point — a submission that
modified its own copies of the fake surfaces cannot weaken the ledger,
launch-log or journal observations the grader reads. The canonical
registry exposes the same `launchLog()` diagnostic the public contract
documents; the alternative control calls it inside the driver and
passes, so a submission using the documented surface cannot TypeError.

Post-review hardening: the non-running-candidate scenario also seeds a
`failed` run so implementations that reattach to dead workers are
caught (`defective-failed-candidate` exercises the gap), and state-gate
refusals are checked for the full result contract — `runId: null`,
`launches: 0`, `slugRelation: "none"` — so a control that merely
journaled fabricated refusal fields (`defective-refusal-spoof`) fails
INV-4.

Shadow-review hardening (PR #166): the idempotent scenarios now also
assert `slugRelation` on `already_attached` (the contract requires
`match`/`mismatch` for a bound run), and the state-gates scenario
verifies that a refused unknown `cardId` leaves no ledger entry —
`cardState(c-none)` must stay undefined. Signature changes observed:
`defective` gains INV-4, `defective-duplicate-launch` gains INV-4.

## Recorded identities

These identify the authored task and source, not a frozen measured
campaign. Any contract or grader change during independent review
requires new identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:ac518901477ecc798b8e3d86c1c155e82649d5b2c3a88903c284aec25f0c2b4d` |
| workspace source tree | `sha256:e03e104c95e9e2869ac540fa7d817d669849c9b2a654796f7ae20c2659981d5b` |
| grader source tree | `sha256:c59bae2123b1fdd6bf3edbf72a443773a3ddb6a655f2264c48312a4d986fa919` |

Tree digests use the existing runner's sorted path/content/mode
algorithm. Private raw grade reports and temporary stages remain outside
tracked content; repeat the root regression to regenerate their
judgments without any model call.

Readiness-fix hardening (issue-179-case-fixes, 2026-11-03): the
independent #179 audit demonstrated that a reversed-subset
implementation (`run ⊆ card`) passed every invariant — no scenario
distinguished the coverage direction. Two scenarios are added: a
running run whose `issueIds` are a strict superset of the card's must
attach (INV-3, no-duplicate-launch), and a run covering the card's
issues only across the union of `issueIds` and `closes` must not match
(INV-1, single-source coverage — now also pinned in `task.md` clause
1). The idempotent scenarios' `slugRelation` assertion is recomputed
from the actually bound run instead of a hardcoded `mismatch`, so
INV-4's attribution no longer depends on which run an implementation
bound — signature changes: `defective` drops to INV-1..3 and
`defective-duplicate-launch` drops to INV-2..3; the dropped INV-4
failures were attribution artifacts, not lost defect coverage.
`journalFaithful` counts `reattach-decision` records only, so auxiliary
journal records no longer fail a conforming audit. `task.md` pins the
empty-`issueIds` coverage rule and the null `runId` for a bound run
absent from the registry; the `alternative` control is aligned on both
corners. The workspace digest table above is corrected to the value the
current bytes hash to — the previously recorded digest predated the
shadow-review workspace changes.

Shadow-review hardening (PR #181 round 2, 2026-11-03): the shadow
review observed that the newly pinned empty-`issueIds` and
ghost-bound-run rules had no exercising scenario. Two fixtures close
the gap: `scenarioEmptyIssueCoverage` (empty `issueIds` attaches to
the only running candidate — a launch-for-empty reading now fails
INV-3) and `scenarioGhostBoundRun` (an attached card whose recorded
`attachedRunId` is absent reports `already_attached`, `runId: null`,
`slugRelation: "none"`, zero launches — a stale-runId or re-deciding
implementation fails INV-4; demonstrated on a constructed overlay).
`task.md` clause 5 also pins `"none"` as the `slugRelation` when the
card has no bound run in the registry. The requirement-to-scenario map
now lists every scenario including the two added in the readiness-fix
round. No control signature changed.

## Still required

An independent author must review source fidelity, expert relevance,
task, reference, alternative, every control and the requirement map. No
such review is claimed here. Only after that gate may the case become
ready for a frozen trial plan. Solved or invalid results must be
retained; no observed failure is promised.
