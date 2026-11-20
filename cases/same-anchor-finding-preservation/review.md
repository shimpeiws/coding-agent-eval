# INV-5 repair evidence and readiness handoff (#195)

## Scope and source fidelity

Base: main `159c95e8312e2cef28f692aaef20b114f0c76879`, the merged #194
audit. Every source blob was checked against that commit's Git tree before
editing. This repair implements the content-matching decision in #195;
it does not reinterpret the private upstream incident or claim a fresh
independent audit. Source fidelity is checked against the existing CW-328
provenance and public task only. Private upstream execution artifacts were
not consulted or copied.

The actual shipped alternative is an anchor-index/FNV implementation that
groups uncarried findings, and preserves seeded split carriers. It is not
an always-one-comment-per-finding implementation. The new reverse-journal
control copies that distinct implementation and changes only append order.
It reproduces the disputed behavior without claiming to reconstruct the
uncommitted third-party submission from #194.

## Before / after

| Control | Main grader | Repaired grader |
| --- | --- | --- |
| Reference | all five pass | all five pass |
| Alternative (anchor index/FNV) | all five pass | all five pass |
| Alternative with reversed journal | INV-1..4 pass; INV-5 fails | all five pass |
| Missing / extra / duplicate-substitution journal | rejected | INV-5 alone fails |
| Wrong kind / findingId / outcome / targetId / digest | rejected | INV-5 alone fails |

The explicitly re-executed before judgment was the reversed-journal
control on main's original grader: `planPure=true planMirror=true record
0 does not mirror decision`, with three decisions for two anchors. The
other baseline signatures were already covered by main's regressions;
the eight newly added negatives' baseline rejection follows directly from
the original count/field checks, rather than an additional baseline run.

The replacement oracle checks equal counts, then consumes exactly one
unused matching record per decision. All five record fields are checked,
including a non-empty digest. There is no extra public verdict/scope field
to bind in `PostDecisionAudit`. The change preserves the existing targetId
null normalization. INV-1..4 scenarios and plan-purity checks are unchanged.
The existing ownership, silent journal, plan-write and no-op defect
signatures remain required by the normal case test.

## Verification

| Check | Observed result |
| --- | --- |
| Root lint | pass |
| Draft-aware case regression | corrected 22-test rerun pending (20 staged controls/starter, canary, parent) |
| Reference / alternative / reverse-journal | all five invariants pass; clean replay reproducible |
| Eight new audit-emission defects | final corrected public-test and exact-signature rerun pending |
| Existing defect controls and starter | exact original signatures preserved |
| Isolation scan | no findings |
| Submission scan | sharing check passes |
| Full `npm test` | running; final result will be recorded in the PR before handoff |
| `git diff --check` | pass |

An initial local full-suite attempt exposed missing executable bits in the
reconstructed CLI fixtures. Restoring their existing Git modes fixed the
fixture test; the full suite was restarted with those modes. No fixture
content change belongs to this repair.

Commands to reproduce without any model calls:

```sh
npm ci
npm run lint
npm run build
node --test dist/scripts/lib/same-anchor-finding-preservation.test.js
npm run check:isolation -- same-anchor-finding-preservation
npm run check:submission
npm test
```

The per-case regression is the draft-aware control gate: it installs and
builds every overlay, runs public tests, scans isolation, grades exact
invariant signatures, verifies unchanged submitted source, and cleanly
replays all three positive designs. `npm run controls --
same-anchor-finding-preservation` intentionally skips drafts and therefore
is not used as evidence that draft controls ran.

## Independent Ready re-audit required

This is an implementation/self-check record, **not** independent Ready
approval. Under #193, a different reviewer must inspect the public task,
requirements, reference, alternative, reverse-order positive and all
negative controls; repeat the tests; verify the identities in
`validation.md`; and reassess contract fairness and source fidelity.
Recorded human author review is still required before draft promotion or
a new frozen plan. Neither approval nor a model trial is supplied here.

`case.json` remains `draft`. No frozen experiments, existing five-case
submission artifacts, or model results are changed by this repair.

## Shadow Review response and evidence correction

Both findings on the first repair commit were valid. Four journal-component
mutations violated the public component contract. The original 21/21
regression and green CI did not expose this because inherited
`NODE_TEST_CONTEXT=child-v8` caused nested `node --test` to skip its files and
exit 0. A direct failing-child probe reproduced that behavior; deleting the
variable made the same child fail. A direct public-test run of the original
missing-record overlay failed with one journal record versus the required two.

The eight negative overlays now mutate only publisher audit emission and
leave FilePostJournal intact. The case regression removes that inherited
context, requires the journal component test in public stdout, and includes
a failing-child canary. Initial claims that the public tests executed for
all new overlays are explicitly withdrawn. Only the corrected 22-test run
and final full-suite results recorded in the PR are authoritative. This
correction changes neither the task/workspace bytes nor the grader identity.
