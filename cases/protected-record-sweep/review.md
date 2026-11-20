# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #128 and merged in #133.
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
- `grader/src/index.ts` (scripted facts/resource/reclaim/fault doubles,
  literal outcome and side-effect assertions), `grader/src/invariants.ts`
- `workspace/` (types, throwing starter, public API smoke tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  five single-defect overlays
- `scripts/lib/protected-record-sweep.test.ts`
- Sources: private issues in the private infrastructure repository —
  #476 (quarantine exemption, fix #481), #433 (per-item fault
  containment, fix #477), #485/#500/#503 (open: resolved-wait fold, dead
  records occupying capacity, precondition-less promote),
  #409/#401/#403; titles and states read directly this pass.

## Findings

Contract sufficiency. `task.md` defines the sweep contract completely: the
absolute protected set (`quarantined`/`export-held`/`foreign-live` — never
reclaimed even when cleanup flags coincide), the per-class reclaim
criteria and their literal reason mapping, the `requiresResource`
precondition gate producing `deferred`, per-item fault containment, and
idempotence (`alreadyReclaimed` kept; empty inventory → no effects).
All rules are public.

Requirement map. `requirements.md` maps all six invariants to literal
assertions over item outcomes, reclaim call order/reasons and fault
targets. The two directions are independently asserted: protected
destruction (INV-1) and dead-state accumulation (INV-2/INV-3). Protection
dominance over secondary flags is pinned by combined-flag scenarios.

Grader fairness. Both extremes fail: `defective` (reclaims everything)
and `reclaim-nothing`; `quarantine-bypass` reproduces the observed
sibling-path exemption gap exactly; `abort-on-fault` and
`no-precondition` cover the fault/precondition axes. The alternative
(per-disposition transition functions) passes — no table structure
required. `destroy-on-flag` proves protection is judged against
disposition, not a single flag.

Controls. Executed in this pass: reference and alternative pass all six
invariants; the aggregate `defective` fails all six; each of the five
single-defect overlays fails its declared targets; the starter fails all
six by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/protected-record-sweep.test.js` | 10/10 subtests pass (~30 s) |
| `npm run check:isolation -- protected-record-sweep` | no findings |
| Contract-vs-scenario audit | protected set, criteria map, precondition gate and fault isolation match the grader's literal assertions |
| Review-side identities (no digest block in `validation.md`) | task.md `6c65f3c1…`, workspace `3b61575d…`, grader `988be5b8…` |

Source fidelity. All cited incidents resolve and map one-to-one: #476 (new
cleanup path lacking the quarantine exemption → `quarantine-bypass`),
#433 (one item's I/O failure aborting the sweep → `abort-on-fault`),
#485 (no fold path for resolved waits → `resolved-wait` criterion), #500
(dead `pending_retry` records occupying live capacity →
`pending-retry`/`budgetExhausted`), #503 (promotion without a
precondition check → `requiresResource`). The protected set is exactly
the three source-observed dispositions.

Distinctness. Population-level reconciliation under protected
dispositions is a new axis: `issue-refinement-quarantine-loop` grades one
quarantine flag's resolution durability, not a sweep's protection/collect
duality; `single-flight-work-admission` (#127) gates *minting*, not
*reclaiming*; `protected-record-sweep`'s destroy-vs-accumulate duality is
inexpressible in either.

Practical relevance. Missing exemption on a new cleanup path,
unconditional flag-driven destruction, one-fault-aborts-all and skipped
preconditions are the observed incident class; the contract is fair.

## Limitations

- Several sources remain open upstream (#485/#500/#503); the synthesized
  criteria may diverge from the eventual fixes (disclosed).
- `validation.md` lacks the recorded-identities block; current digests
  recorded above.

## Decision

**Ready.** No contract ambiguity, protection-rule error, grader defect or
isolation violation was found. `case.json` is promoted to `status:
"ready"`. No model result or admission implication follows — eligibility
stays with #84/#85.
