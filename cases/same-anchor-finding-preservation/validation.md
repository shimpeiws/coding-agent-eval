# Authoring validation — 2026-11-02; INV-5 repair — 2026-11-03

Synthetic offline authoring checks for #148. These are not measured model
trials, do not qualify a frontier failure and do not satisfy independent
author review. Case status remains `draft`.

## Executed commands and outcomes

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass |
| `node --test dist/scripts/lib/same-anchor-finding-preservation.test.js` | pending final rerun: twenty control/starter subtests, a failing-child canary, and their parent; all exact invariant signatures match `controls/README.md` |
| `npm run seed:cache -- same-anchor-finding-preservation` | workspace and grader cache seeded |
| `npm run check:isolation -- same-anchor-finding-preservation` | no findings |
| `npm run check:workspaces -- same-anchor-finding-preservation` | install, build and public component tests pass |
| Public build and tests in every control stage | install, build and public component tests pass for the reference, alternative, every defective control and the starter, so an overlay that fails to build surfaces as a signature mismatch |
| Pristine starter | public tests pass; private grade is `fail` on INV-1..INV-5 for the unimplemented entry point, not an import/runtime/grader error |
| Clean reference, alternative and reverse-journal replay | each agrees across two independent grading copies on pass and all five invariant results |
| Isolation/contamination | each control uses a fresh stage; source/grader identities and submitted sources remain unchanged |
| `git diff --check` | pass |

The scenario set seeds literal verdict and comment registries across
process-lifetime spawns: two distinct findings at one anchor with a
third elsewhere, a pure dry-run plan from a separate lifetime, a
reworded finding against a seeded own-authored carrier, identical
reposts within a lifetime and across a restart, a foreign-authored
marker-spoofing comment beside a marker-mismatched own comment, a
reword applied by a fresh process lifetime, a reword inside a valid
split-carrier layout where each finding already occupies its own
comment, and a dry-run plan against an existing carrier that must
report the update it would take without writing. No grader or control
files are copied into a prepared agent workspace.

## Recorded identities

These identify the authored task and source, not a frozen measured campaign.
Any contract or grader change during independent review requires new
identities before a measurement plan is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:e48851fbf3e2a3994027dac50c968a390a8d6a6621b8fb9afb218ea5192fe8a0` |
| workspace source tree | `sha256:4a7848458b3ddb0ba61ef2c75619524777d1aee276b007a30cd3af9d9a068d0e` |
| grader source tree | `sha256:3b2fc997af380a098a328a320a753886057fc54ce4096dd41f04b9dd31de9d3a` |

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

## Repair validation (#195)

The original #194 audit counterexample is now a committed positive overlay,
`controls/reverse-journal`, derived from the alternative implementation.
On unmodified main's grader it fails **INV-5 alone** (first record does not
mirror the first decision). With the repaired oracle it must pass all five
invariants, including the multi-decision fixture and clean replay. The
root regression also stages eight new negative publisher audit-emission controls and checks
their exact **INV-5-only** failure signatures. Every stage is isolated,
installed offline, and public-tested before grading; no build/import error
can count as a successful negative control.

The earlier identity table did not match main's actual authored bytes.
The table above is re-pinned from the verified `159c95e` checkout plus this
repair, using the runner's current tree-digest algorithm. `task.md` and
workspace bytes are unchanged; their corrected pins are metadata repairs.
The actual baseline grader identity was
`sha256:dde1c19d1a17668b763c35024621bf583975476138dca363f3309687e69c427f`.
There is no frozen experiment/protocol pin for this unmeasured draft;
historical experiment and submission artifacts are untouched.

See `review.md` for the before/after judgment, verification results,
source-fidelity limits and independent Ready re-audit handoff. The report
in `docs/reviews/issue-193-case-readiness.md` remains the historical audit,
not a new Ready verdict. Status stays draft pending separate independent
re-audit and recorded human author approval. No frontier trial was run.

## Shadow Review correction

The initial 21/21 report was insufficient evidence of public-test execution:
Node inherited `NODE_TEST_CONTEXT=child-v8` into nested `node --test`, which
reported recursive-runner skipping and exit 0. A direct canary reproduced
exit 0 with inherited context and exit 1 after removing it. A direct run of
the original missing-record overlay failed the public journal test (one
record instead of two), confirming the review finding.

Both findings are addressed by preserving FilePostJournal and mutating only
publisher audit emission, removing that context from public subprocesses,
requiring the journal test's name in the output, and adding a failing-child
canary. The initial claim that all eight overlays passed actual public tests
is withdrawn; only the corrected rerun and its recorded PR result count as
evidence. The corrected case regression contains 22 tests including parent.
