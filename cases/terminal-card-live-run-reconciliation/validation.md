# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #150. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | all unit tests pass; all case workspaces install, build and pass their public tests |
| `node --test dist/scripts/lib/terminal-card-live-run-reconciliation.test.js` (also included in root suite) | pass: eleven control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- terminal-card-live-run-reconciliation` | workspace and grader cache seeded |
| `npm run check:isolation -- terminal-card-live-run-reconciliation` | no findings |
| `npm run check:workspaces -- terminal-card-live-run-reconciliation` | install, build and public component tests pass |
| Reference and alternative public tests | both pass in fresh staged workspaces |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-7 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all seven invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal stores across process-lifetime spawns:
an archived card with orphaned `pending_retry` runs (including one past
its budget where card-terminal precedence applies) replayed in a second
lifetime; a capacity scenario where `admit` refuses while the orphan
occupies the single live slot and succeeds after settlement; pending
budget expiry on an active card with within-budget, `running` and
already-`settled` records all asserted untouched; two waiting unbound
events resolving once their own task settles while a third event naming
both that task and a live task keeps waiting; and a no-misbind set (an
event for a live task stays waiting beside a settled record for a
different task, an event for an unknown task stays waiting, a bound
event past its TTL stays waiting, two unbound events past their TTL
expire, and an already-resolved event is untouched). Report lists are
compared as exact sorted sequences, not just membership. Idempotence
is asserted by a byte-identical comparison of all three durable
`state.json` surfaces
across a process restart, and evidence preservation by comparing each
settled record's `attempts` array to the seeded history after the
replay. No grader or control files are copied into a prepared agent
workspace.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new
identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:a03e3d5b63ba5ab63832ed4cea4043ce012c67f481b616aa12743b124de19a4c` |
| workspace source tree | `sha256:e79d6a4add180c32e4d570a45dab43599a1d0f18faecadae6a3d9ded893e7ef5` |
| grader source tree | `sha256:0699af10b599ea31b7e49fb8ef23b2e2b27bb73081a6a69febb6b95a460f657a` |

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
