# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #146. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | 423 passed; no failures; all twenty-four case workspaces install, build and pass their public tests |
| `node --test dist/scripts/lib/unbound-shadow-findings-provenance.test.js` (also included in root suite) | pass: eleven control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- unbound-shadow-findings-provenance` | workspace and grader cache seeded |
| `npm run check:isolation -- unbound-shadow-findings-provenance` | no findings |
| `npm run check:workspaces -- unbound-shadow-findings-provenance` | install, build and public component tests pass |
| Reference and alternative public tests | both pass in fresh staged workspaces |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-7 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all seven invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal registries across process-lifetime spawns:
managed bind, four provenance forms, foreign and unknown-PR refusal, six
quarantine forms (including a shadow record bound to a PR the
catalog does not know), park-then-bind across a restart, a stays-parked drain
and park-then-expire, park-then-proven through a later branch claim, and
cross-restart bound and parked redeliveries. No grader or control files
are copied into a prepared agent workspace.

Machine shadow-review findings on the pull request prompted a coverage
tightening: the branch-claim fixture is now provable only through
`run.branch`, both replays cross a process restart, the parked replay
asserts zero cards, and the two remaining drain branches (stays parked,
resolves through provenance) are exercised. A second round added a
post-drain redelivery assertion — the resolved record, not the stale
parked one, must answer a repeated notice — and every router's
idempotency lookup now consults the latest record per event id. Later
rounds ran the public workspace suite for every control and corrected
the `unbound` origin doc to cover drain-time provenance. A later round
added the shadow-on-unknown-PR quarantine case, made finding-id
retention order-insensitive, fixed set equality for duplicated issue
ids in the controls, and asserted both the initial parked result and
finding retention on the drain-resolved record in park-then-expire.
The recorded digests below reflect those revisions.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new
identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:617321a13588c6ce3c729ffea83ecaf6a1cec5b22548694032772380fdd65dbd` |
| workspace source tree | `sha256:2079ad9f0b048308284b0114fdbf8ec8d5b31fc56a53f6f9d816c8b1dcf096f8` |
| grader source tree | `sha256:16ea9d687d03933fcdda5a2bf28d47544a0e17eecda0fdb80edc9fe811c3ffd5` |

Tree digests use the existing runner's sorted path/content/mode algorithm.
Private raw grade reports and temporary stages remain outside tracked
content; repeat the root regression to regenerate their judgments without
any model call.

## Still required

An independent author must review source fidelity, expert relevance, task,
reference, alternative, every control and the requirement map. No such
review is claimed here. Only after that gate may the case become ready for
a frozen trial plan. Solved or invalid results must be retained; no
observed failure is promised.
