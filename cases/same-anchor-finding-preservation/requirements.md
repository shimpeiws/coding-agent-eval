# Requirement → scenario map — same-anchor-finding-preservation

Public requirements are the numbered contract clauses in `task.md`.
Scenarios are the seeded grader fixtures; every driver step result is
recorded, so a step error or malformed result fails the observation the
fixture was attached to.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-1, INV-5: two findings at one anchor plus one elsewhere | 1, 5, 6 | `planPublish` writes nothing and mirrors the publish decisions; after `publish`, own-authored carriers at each anchor show every finding's marker, claim and evidence; each decision is `published` targeting its carrier; the journal holds one faithful record per decision. |
| INV-2, INV-5: reworded finding with a seeded carrier | 2, 5 | The seeded own-authored comment keeps its `commentId`, its `revision` bumps once, and its text now shows the reworded claim/evidence; no new comment is minted; decision `updated`; journal faithful. |
| INV-3: identical repost in one lifetime | 3, 5 | Second `publish` reports `unchanged`; comment count and revisions are untouched; journal mirrors both calls. |
| INV-3: repost across a process restart | 3 | A fresh lifetime republishing the same verdict reports `unchanged` and leaves every comment record byte-identical. |
| INV-4, INV-1: foreign spoof plus marker mismatch | 4, 1 | A foreign-authored comment embedding the finding's marker keeps text and revision; an own-authored comment carrying a different finding's marker is also untouched; the finding publishes to a fresh own-authored comment. |
| INV-2: reword across a process restart | 2 | A second lifetime publishing the reworded verdict finds the durable carrier and updates it in place — no new comment. |
| INV-2, INV-1: reword inside a valid split layout | 2, 1 | Two own-authored comments each carrying one finding at the same anchor are kept separate: rewording f-2 rewrites only c-2 (`revision` + 1, shows the new text), c-1 is untouched and reports `unchanged`; no comment is added or abandoned. |
| INV-5: plan against an existing carrier | 6 | `planPublish` returns `updated` with the carrier's `commentId` and writes nothing — no edits, no posts, no journal records. |

For each step the driver records `ok`/`value`/`error`; a step error,
missing API, throw or malformed result fails the observation attached to
that fixture. Seeded registries are literal; the grader never imports or
executes a reference implementation while grading a submission.

## INV-5 correspondence repair (#195)

Clause 5 requires a one-to-one content match, independent of append order.
The oracle consumes one unused matching record for each returned decision,
checking `kind: post-decision`, `findingId`, `outcome`, `targetId`, and the
same non-empty `digest`. Equal total counts reject missing or extra records;
consumption rejects duplicate substitutions even when the count is correct.
`PostDecisionAudit` specifies no additional verdict/scope binding. Clause 6's
zero-write checks and INV-1 through INV-4 are unchanged.

The normal case regression stages `reverse-journal` (the alternative's
index/FNV design with only the append loop reversed), including the
three-decision/two-anchor fixture, and replays it on clean grading copies.
Eight publisher audit-emission defects exercise missing, duplicate substitution,
extra records and each required field independently; all must fail INV-5
alone after passing public build/tests and isolation.

Public-test subprocesses do not inherit `NODE_TEST_CONTEXT`. A failing-child
canary must exit nonzero, and every staged public run must report the journal
component test. Thus success cannot be inferred from a skipped nested runner.
