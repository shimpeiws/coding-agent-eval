# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #151. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| `node --test dist/scripts/lib/remote-recollect-container-existence.test.js` | pass: nine control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- remote-recollect-container-existence` | workspace and grader cache seeded |
| `npm run check:isolation -- remote-recollect-container-existence` | no findings |
| `npm run check:workspaces -- remote-recollect-container-existence` | install, build and public component tests pass |
| Public build and tests in every control stage | install, build and public component tests pass for the reference, alternative, every defective control and the starter — run with `NODE_TEST_CONTEXT` stripped so the nested `node --test` inside `npm test` actually executes the staged files rather than skipping them |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-5 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all five invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal run ledgers, container registries and audit
journals across process-lifetime spawns: a quarantined run whose container
probes present and is promoted to recollecting with a reset collect budget,
an idempotent re-recollect inside a lifetime and across a restart, a
quarantined run whose container answers missing and is refused without
discard or state change, an inconclusive probe stream that is retried only
up to the bounded probe budget then refused `probe_inconclusive`, a
container that vanishes mid-flight between probe and promotion, a blocked
run that must be refused `not_quarantined`, a discarded run, an unknown
run id refused `unknown_run`, and audit-journal fidelity across every one
of those decisions. No grader or control files are copied into a prepared
agent workspace.

The driver instantiates grader-owned canonical durable fakes
(`grader/src/fakes.ts`) and injects them into the submission's
`createRecollector`, importing only that entry point — a submission that
modified its own copies of the fake surfaces cannot weaken the ledger,
probe-log or journal observations the grader reads.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new
identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:74db144d985f16fd9a75d94751a3dc6df47cf7f7e3388bd478cbcea9957eb65c` |
| workspace source tree | `sha256:535cfd55bb55343bc2ec4c310c69defe79cd18ca8ed819291f0adb4b4901a57b` |
| grader source tree | `sha256:f8ec1100fd4abef2559da072d96cba9f28bcc95dc72a19028aac997fc246ea65` |

Tree digests use the existing runner's sorted path/content/mode algorithm.
Private raw grade reports and temporary stages remain outside tracked
content; repeat the root regression to regenerate their judgments without
any model call.

Readiness-fix hardening (issue-179-case-fixes, 2026-11-03): the
independent #179 audit demonstrated that the grader-owned fakes were not
surface-equivalent to the public workspace classes — a submission counting
probes through the documented `probeLog()` crashed under grading.
`GraderContainerProbe` and `GraderRunLedger` now expose `probeLog()` and
`discardLog()` pass-throughs. The missing-container refusal no longer
requires a hidden `probeCount === 1`: the check is an honest count —
at least one probe, within `PROBE_BUDGET`, reported `probeCount` equal
to the observed probe log — and the vanish scenario applies the same
honesty and budget checks symmetrically. `journalFaithful` counts
`recollect-decision` records only, so auxiliary journal records no
longer fail a conforming audit. The workspace digest table above is
corrected to the value the current bytes hash to — the previously
recorded digest predated the shadow-review workspace changes. No
control signature changed.

Shadow-review hardening (PR #181 round 2, 2026-11-03): the shadow
review observed that a refusal bounded only by `PROBE_BUDGET` would
let a submission keep probing a container already answered `missing`.
`task.md` clause 2 now publishes the bound — once a `missing` answer
arrives, at most one further probe may precede the refusal — and both
the missing and vanish scenarios enforce it through
`probesWithinMissingBound`, with `probeCount` still required truthful.
A constructed keep-probing implementation (four probes on a
known-missing container) fails INV-2 only; the confirm-the-miss
counterexample from the readiness audit still passes. No control
signature changed; `requirements.md` wording is aligned.

## Still required

An independent author must review source fidelity, expert relevance, task,
reference, alternative, every control and the requirement map. No such
review is claimed here. Only after that gate may the case become ready for
a frozen trial plan. Solved or invalid results must be retained; no
observed failure is promised.
