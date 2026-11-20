# Authoring validation — 2026-11-02

Synthetic offline authoring checks for #149. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| Root `npm test` | all unit tests pass; all case workspaces install, build and pass their public tests |
| `node --test dist/scripts/lib/partial-propose-publication-recovery.test.js` (also included in root suite) | pass: eleven control/starter subtests plus their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- partial-propose-publication-recovery` | workspace and grader cache seeded |
| `npm run check:isolation -- partial-propose-publication-recovery` | no findings |
| `npm run check:workspaces -- partial-propose-publication-recovery` | install, build and public component tests pass |
| Reference and alternative public tests | both pass in fresh staged workspaces |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-7 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference replay | two independent grading copies agree on pass and all seven invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal stores across process-lifetime spawns:
clean publish with in-lifetime replay, retry after success across a
restart, push-only partial recovery, a scripted lost create
acknowledgement adopted in a later lifetime, a closed lane PR that
neither blocks nor is adopted, and the refusal set
(diverged branch, foreign PR without a marker, marked PR at a different
sha, matching-sha PR without a marker, matching-sha PR with a foreign
marker, diverged published record, unknown run). Every no-mutation
assertion compares the full branch/PR surface (including title and
base) before and after the propose, not only the applied-op log, so
writes made outside the contract methods are caught. The created-PR
body is checked with the same substring marker semantics as
`hasIdentityMarker`, history seqs are required to be strictly
increasing rather than a fixed literal numbering, refusal history
entries must carry the typed reason, and earlier attempt entries must
remain enumerable after adoption. No grader or control files are
copied into a prepared agent workspace.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new
identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:0ea303cd7a280814a6b04ce91ce2e470c20767807aab5acc8b7add745c2002d8` |
| workspace source tree | `sha256:bfa6c3f3725fad4ab4e4fd8eff5ab1b75c2b0e2cab168587493196023f969207` |
| grader source tree | `sha256:6fd2a96e35710ce2ff4673ee60dabed3306339c0381c8f02882cc93e00909165` |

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
