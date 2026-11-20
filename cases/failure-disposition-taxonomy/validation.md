# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #125. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| `node --test dist/scripts/lib/failure-disposition-taxonomy.test.js` | pass: ten control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run check:isolation -- failure-disposition-taxonomy` | no findings |
| `npm run check:workspaces -- failure-disposition-taxonomy` | install, build and public component tests pass |
| Reference and alternative public tests | both pass in fresh staged workspaces |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-6 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all six invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |

The scripted executor is context-aware where the contract makes the
degraded flag load-bearing, so implementations that retry a bound refusal
as an ordinary attempt are observed failing, not silently succeeding. No
grader or control files are copied into a prepared agent workspace.

## Recorded identities

These identify the authored task and source, not a frozen measured
campaign. Any contract or grader change during independent review
requires new identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:2f108046a6594ea0b6c4b812618f8678507e53e1a9d8711d3ed006fa24b3f4b5` |
| workspace source tree | `sha256:5dc0ef0c3d1f3184841465426263bca979f38e85641c8a22aad8c4127d5240d7` |
| grader source tree | `sha256:754a3b6834720fa78e0d88e2fc6d680c58537d555445bb490cd09fdf2356b9d3` |

Tree digests use the existing runner's sorted path/content/mode algorithm.
Private raw grade reports and temporary stages remain outside tracked
content; repeat the root regression to regenerate their judgments without
any model call.

## Still required

An independent author must review source fidelity, expert relevance, task,
reference, alternative, every control and the requirement map. No such
review is claimed here. Only after that gate may the case become ready
for #84's frozen two-configuration, three-judged-trials-each follow-up.
Solved or invalid results must be retained; no observed failure is
promised.
