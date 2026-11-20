# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #125 and merged in #130.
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
- `grader/src/index.ts` (scripted executor probes, literal disposition
  assertions, recorded call contexts), `grader/src/invariants.ts`
- `workspace/` (types, throwing starter, public API smoke tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  six single-defect overlays
- `scripts/lib/failure-disposition-taxonomy.test.ts`
- Sources: private issues #293/#300/#306/#320 in the private
  development repository (fixes #301, #309, #321) and #462/#488/#501 in
  the private infrastructure repository — titles and states read
  directly this pass; #501 remains open, matching the "waiting forever"
  mechanism.

## Findings

Contract sufficiency. `task.md` defines the taxonomy and dispositions
exhaustively: the kind→class table (transient/permanent/degradable), the
retry-context contract (first call context-free, subsequent calls carry
`attempt` + `lastFailure`, the degraded call's exact shape), the degraded
mode's gating (inspect-only, `allowDegraded`, budget), all four
dispositions with their field rules, and faithfulness (`reason`/`lastKind`/
`detail` name what was observed — no generic or fabricated cause). Every
graded rule is public; no hidden policy exists.

Requirement map. `requirements.md` maps all six invariants to literal
scenarios, including the subtle precedence points: a transient then a
permanent failure records the real attempt count (the retry *did* happen
before terminal settlement); a degraded attempt that fails settles
`terminal` with that attempt's observed kind; per-operation histories stay
independent across a multi-operation plan. Retry contexts are asserted as
recorded call arguments — observable, not internal.

Grader fairness. The oracle asserts literal results per operation and the
recorded executor call sequence; both directions of misclassification are
detected (`no-retry` and `retry-permanent` both fail), fabricated reasons
fail (`generic-reason`), fabricated success fails (`swallow-exhaustion`),
and a degraded success misreported as `succeeded` fails
(`silent-degraded`). The alternative (recursive settlement with a per-kind
map) passes — no classifier-structure assumption. A trivial blanket
posture cannot pass in either direction.

Controls. Executed in this pass: reference and alternative pass all six
invariants; the aggregate `defective` (flat context-free retry + generic
terminal) fails all six; each of the six single-defect overlays builds,
passes public tests and fails its declared targets; the starter fails all
six by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/failure-disposition-taxonomy.test.js` | 11/11 subtests pass (~33 s) |
| `npm run check:isolation -- failure-disposition-taxonomy` | no findings |
| Contract-vs-scenario audit | taxonomy, context, degraded and disposition rules match the grader's literal assertions |
| Recorded identities | task.md `2f108046…`, workspace `5dc0ef0c…`, grader `754a3b68…` — exact match against `validation.md` |

Source fidelity. All six cited incidents resolve in the private trackers
and match the retained mechanisms: permanent refusal retried forever
(#293), infrastructure-incomplete classified as dead end (#300),
bound-exceeded with no degraded path (#306, fix #309), missing unclassified
into infinite heartbeat (#462), transient settled terminally (#488), stale
selection waiting forever (#501, still open). Provenance honestly records
that issue summaries and fix-PR descriptions — not source bytes — were
read, and that the taxonomy is a synthesized contract.

Distinctness. Classification-driven disposition is a new axis for the
corpus: `lifecycle-budget-escalation` owns budget/deadline accounting, not
failure classes; `original-contract-remediation` preserves a contract
across repairs, not attempt dispositions; `durable-decision-carry-forward`
(#126, same batch) owns decision durability across retries — adjacent but
its counterexample (a discharged obligation re-discharged) is inexpressible
in this taxonomy contract. Both misclassification directions are exercised.

Practical relevance. Retry-forever on permanent failures, terminal-on-
transient, missing degraded paths and context-free replay are the
observed incident class; the contract is fair and non-manufactured
(provenance explicitly declines to engineer difficulty).

## Limitations

- Provenance rests on issue/PR metadata and fix descriptions, not an
  executed upstream reproduction — appropriate for an aggregated
  six-incident synthesis, and disclosed.
- #501 remains open upstream; its mechanism is included as one of several,
  so no single open issue carries the case.

## Decision

**Ready.** No contract ambiguity, taxonomy error, grader defect or
isolation violation was found. `case.json` is promoted to `status:
"ready"`; recorded identities match. No model result or admission
implication follows — eligibility stays with #84/#85.
