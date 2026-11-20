# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #147. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| `node --test dist/scripts/lib/retry-exhaustion-proof-boundary.test.js` | pass: nine control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- retry-exhaustion-proof-boundary` | workspace and grader cache seeded |
| `npm run check:isolation -- retry-exhaustion-proof-boundary` | no findings |
| `npm run check:workspaces -- retry-exhaustion-proof-boundary` | install, build and public component tests pass |
| Public build and tests in every control stage | install, build and public component tests pass for the reference, alternative, every defective control and the starter, so an overlay that fails to build surfaces as a signature mismatch |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-5 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all five invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal registries across process-lifetime spawns:
transient-then-worker-fix_env refusals (one and four consumed retries),
an unknown run, record-flag and event-only exhaustion markers, a blocked
verdict with no marker, exhaustion markers without a blocked verdict
(`fix_env` + record flag, `complete` + same-incarnation `exhausted`
event), a launch reset followed by a no-op re-launch, a stale
incarnation-1 exhaustion marker after a launch, and a re-launch issued
by a fresh process lifetime. No grader or control files are copied into
a prepared agent workspace.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new
identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:c52e12396498a777a8f69b886c2876bf9c0f4aad932b6e6e5ef11910d9da7a64` |
| workspace source tree | `sha256:527627fb5db084675e126c53d8e5acc9c63fc679168bd8b1785eef06fba35bac` |
| grader source tree | `sha256:882573fab1481cd66d3ed44fc1db3f85c5f6f8728a4bfe27ee146128b9e03285` |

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
