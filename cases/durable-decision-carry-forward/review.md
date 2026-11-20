# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #126 and merged in #131.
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
- `grader/src/index.ts` (durable store harness, event/report/wait/store
  assertions), `grader/src/invariants.ts`
- `workspace/` (types, throwing starter, public API smoke tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  six single-defect overlays
- `scripts/lib/durable-decision-carry-forward.test.ts`
- Sources: private issues #290/#349 in the private development
  repository (fixes #292, #350) and #459 in the private infrastructure
  repository (fix #469) — titles and states read directly this pass; all
  closed via their recorded fixes.

## Findings

Contract sufficiency. `task.md` defines the carry-forward contract
completely: decision matching by `findingId` across generations/episodes,
suppression (`dismiss`/`accept`) never consumed, `fix` as an armed repair
directive discharged only by a `completed` outcome, non-completed outcomes
arming the next run with the recorded retry context, a discharged-but-open
finding becoming unanswered again, the single-wait payload containing
exactly the unanswered actionable findings (meta excluded), and no wait
for a run with nothing answerable. All rules are public.

Requirement map. `requirements.md` maps all six invariants to literal
assertions over events, wait payloads, repair-call contexts and durable
store fields — observable, implementation-free. The precedence subtleties
are pinned: an armed finding is neither halted nor resolved;
`discharged` + open re-answers; first dispatch carries no context, later
dispatches carry the recorded `{attempts, lastOutcome}` exactly.

Grader fairness. The harness owns the durable store across run boundaries,
so generation-crossing is provably tested. Both degenerate postures fail:
`defective` (never consults the store → everything re-halts) and the
inverse-direction defects (`suppress-fix`, `unanswerable-wait`,
`meta-halt`). `discharge-on-dispatch` targets the second observed incident
directly. The alternative (dispatch table with per-finding closures)
passes — no structural assumption. No fabricated wait or blind replay can
pass.

Controls. Executed in this pass: reference and alternative pass all six
invariants; the aggregate `defective` fails all six; each of the six
single-defect overlays fails its declared targets; the starter fails all
six by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/durable-decision-carry-forward.test.js` | 11/11 subtests pass (~33 s) |
| `npm run check:isolation -- durable-decision-carry-forward` | no findings |
| Contract-vs-scenario audit | carry-forward, discharge-binding, wait-payload and meta rules match the grader's literal assertions |
| Review-side identities (this case's `validation.md` records no digest block) | task.md `47fb03eb…`, workspace `55c0ad23…`, grader `1c39805b…` |

Source fidelity. Both incidents resolve and match: #290 (unconsumed
judgments handoff → infinite re-halt loop; fixed by #292) maps to the
carry-forward obligation; #349 (non-completed fix run discharging the
judgment; fixed by #350) maps to discharge binding; infrastructure
issue #459 (generation-crossing fix answers lost; fixed by #469) maps
to the generation semantics. The synthesized vocabulary (`armed`,
`ignored-meta`, `halt-<runId>`) is disclosed as case-pinned.

Distinctness. Versus `durable-review-state`: durable *review progress*
across restarts, not human-decision binding across generations. Versus
`issue-refinement-quarantine-loop`: human-resolution durability for one
quarantine flag — adjacent, but that case grades stopping a dismissed
flag from looping, not per-finding decision discharge/retry semantics.
Versus `failure-disposition-taxonomy` (#125, same batch): failure-class
disposition vs decision carry-forward — a discharged-but-open finding
re-answering is inexpressible in the taxonomy contract.

Practical relevance. Re-halt loops on decided findings, premature
discharge and dropped retry context are the observed incident class; the
contract is fair and non-manufactured.

## Limitations

- `validation.md` lacks the recorded-identities block the earlier cases
  use; this review records the current digests above instead. Suggest
  (non-blocking) adopting the identities block uniformly in a follow-up.
- Provenance rests on issue/PR metadata and fix descriptions; disclosed.

## Decision

**Ready.** No contract ambiguity, carry-forward error, grader defect or
isolation violation was found. `case.json` is promoted to `status:
"ready"`. No model result or admission implication follows — eligibility
stays with #84/#85.
