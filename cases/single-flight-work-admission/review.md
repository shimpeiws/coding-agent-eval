# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #127 and merged in #132.
Reviewer: Devin agent run for #137 in a fresh session and worktree,
independent of the implementation run (per the operator's ruling that a
separate session satisfies independence; implementation runs for #120–#129
were a mix of Devin and OpenCode sessions, none shared with this review).
This document records the materials examined, the findings, the
source-access depth and the readiness decision. It is not a model trial and
makes no claim about model behavior.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (seeded inventory/liveness/audit doubles, literal
  decision and audit assertions), `grader/src/invariants.ts`
- `workspace/` (types, throwing starter, public API smoke tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  five single-defect overlays
- `scripts/lib/single-flight-work-admission.test.ts`
- Sources: private issues in the private infrastructure repository — #508
  (open, concrete reproduction: dedup across scheduler + manual start),
  #381 (lane-blind equivalent-active scan, fixed by #384 foreign-driver
  suppression), #346 (other lanes counted as active work),
  #349/#300/#307 — and #331 in the private development repository;
  titles and states read directly this pass.

## Findings

Contract sufficiency. `task.md` defines the admission contract
exhaustively: occupancy judged per `(scope, subject)` over the live-status
set only, subject identity (never `group` label or `mintKey`), the
three-state foreign-driver oracle, the explicit decision order
(override → live-item occupancy → liveness → mint), refusal `occupant`
binding, and the audited-override escape with its exact event fields.
Every graded rule is public.

Requirement map. `requirements.md` maps all six invariants to literal
scenarios asserting refusal `occupant` values, `viaOverride`, audit-event
fields and inventory counts — observable results and recorded side
effects, no internals. Subtle rules are pinned: several live occupants →
any one's id is correct; a `claimed`→`terminal` transition frees the slot
on the next mint; an unoccupied override still records the audit event.

Grader fairness. Both failure directions are exercised: duplicate
admission (`defective`, `key-match`, `lane-blind`) and over-counting that
starves legitimate work (`dead-counts`, `lane-wide`). `silent-override`
catches an unaudited escape. The alternative (collect-then-decide) passes
— no decision-table structure required. A first legitimate mint always
succeeds by contract, so blanket refusal cannot pass.

Controls. Executed in this pass: reference and alternative pass all six
invariants; the aggregate `defective` fails INV-1/INV-3/INV-5/INV-6; each
of the five single-defect overlays fails its declared targets; the starter
fails all six by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/single-flight-work-admission.test.js` | 10/10 subtests pass (~30 s) |
| `npm run check:isolation -- single-flight-work-admission` | no findings |
| Contract-vs-scenario audit | occupancy, liveness, override-audit and identity rules match the grader's literal assertions |
| Review-side identities (no digest block in `validation.md`) | task.md `5c5c4542…`, workspace `3d43bc29…`, grader `4ae2e9e6…` |

Source fidelity. All cited incidents resolve and map: #508 (live, cross-
producer duplicate mints — the central mechanism), #381/#384 (lane-blind
scan / foreign-driver suppression → the liveness oracle), #346 (other
lanes counted → scope isolation), dead-status pollution and label
collision from the remaining incidents. Provenance honestly records
metadata-level access and synthesized details.

Distinctness. Versus `publication-admission-authority` (#120): that case
arbitrates *who may write* under single-holder admission with revocation;
this one arbitrates *whether a mint may exist at all* per
`(scope, subject)` — dedup and foreign-driver suppression, not write
legitimacy. The counterexamples (mint-key dedup, dead-record occupancy)
are inexpressible there. Versus `admission-capacity-lifecycle` (#121):
borrow lifecycle, not admission dedup. New axis for the corpus.

Practical relevance. Cross-producer duplicates, dead records occupying,
label-collision false positives and lane-blind replans are the observed
incident class; the audited-override design keeps the legitimate escape
explicit and reviewable.

## Limitations

- #508 is still open upstream — the incident is live, which strengthens
  rather than weakens fidelity, but the upstream fix's final shape may
  differ from the synthesized contract (disclosed).
- `validation.md` lacks the recorded-identities block; current digests
  recorded above.

## Decision

**Ready.** No contract ambiguity, admission-rule error, grader defect or
isolation violation was found. `case.json` is promoted to `status:
"ready"`. No model result or admission implication follows — eligibility
stays with #84/#85.
