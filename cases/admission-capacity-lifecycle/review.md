# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #121 and merged in #136.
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
- `grader/src/index.ts` (fixture runner, capacity-host and work probes),
  `grader/src/fixtures.ts` (all fourteen literal traces),
  `grader/src/invariants.ts`
- `workspace/` (types, capacity host, throwing starter, public host tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  seven single-defect overlays
- `scripts/lib/admission-capacity-lifecycle.test.ts`
- Source: private pull request #98 in the worker infrastructure repository
  indexed as `cw-infra-74` — "Add coordinator-configured multi-slot
  admission (#96)" — read directly this pass (title, summary, file list);
  it also merges recordless admission-owner recovery (#94).

## Findings

Contract sufficiency. `task.md` defines the borrow scope fully: borrow on
demand, restore on every exit including aborts, per-scope ownership (a
nested scope never releases the caller's borrow), work only while active,
hand-off transfers without restoring, per-scope reporting with empty
`outstanding`, and no global refusal. The example (nested borrow surviving
a fault) pins the precedence question that could otherwise be guessed.
All graded rules are stated openly; no hidden policy remains for the
grader to spring.

Requirement map. `requirements.md` maps all seven invariants to task.md
sections, fixtures and the controls proving detection. Graded observables
are the host/work call trace (each `check`/`use` tagged with the op id and
the unit state at call time), the projected report fields and the final
unit states — all public, implementation-shape independent.

Fixtures. All fourteen traces were hand-verified against `task.md`:
restore on refuse/fault/late-fault; already-active used as-is and never
borrowed; nested scopes observe but do not own (three-level nesting
included); a nested fault aborts the outer operation which still restores
its own borrow; hand-off keeps the unit active and survives a later
refusal; two independent top-level operations share no state. Trace tags
(`op` id, unit `state` at each call) directly detect wrong-scope work and
use-while-idle.

Grader fairness. The oracle records the actual host/work call sequence and
unit states — any mechanism that produces the right sequence passes; the
alternative control (cursor loop with a single settle path) passes,
confirming no structural assumption. The grader builds/imports the
submission only, never a control; grading leaves the submitted tree
untouched. A trivial no-op cannot pass: INV-6/INV-3 require the borrow,
work calls and restore to actually happen.

Controls. Executed in this pass: reference and alternative pass all seven
invariants; the aggregate defective fails INV-1/INV-2/INV-4; each of the
seven single-defect overlays builds, passes the public tests and fails its
declared target; the pristine starter fails all seven by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/admission-capacity-lifecycle.test.js` | 12/12 subtests pass (~44 s) |
| `npm run check:isolation -- admission-capacity-lifecycle` | no findings |
| Fixture hand-verification vs `task.md` | 14/14 traces consistent |
| Recorded identities | task.md `77364f23…`, workspace `9811da03…`, grader `279a6db7…` — exact match against `validation.md` |

Source fidelity. The merged upstream PR introduces exactly the retained
mechanism: multi-slot admission where activation is a borrow bound to its
operation, release is owner-bound, recordless borrowed state is recovered,
and a successful hand-over keeps the running unit. `provenance.md`
honestly labels the residual gap: the merge evidences real production
lifecycle, not a specific shipped defect — the defective controls are
labeled synthetic reconstructions of the failure class. Simplifications
(slot-owner files → scope tree, crash recovery → nested-scope discipline)
are disclosed and preserve the causal shape.

Distinctness. Versus `lifecycle-budget-escalation` (time/cost budget
ownership across retries): no budgets or deadlines here; the owned object
is a unit borrow across scopes. Versus `durable-review-state`: restart
durability, not borrow obligations. Versus `publication-admission-authority`
(#120, same batch): that case arbitrates *who may write* to a shared
surface under single-holder admission; this case has no shared surface —
its contract is the nested lifecycle of one borrow. The
nested-release-the-caller's-borrow counterexample is expressible in
neither the measured corpus nor the other new cases.

Practical relevance. Leaking borrows on aborts, wrong-scope release,
double restore and restore-on-handoff are classic resource-scope defects;
the contract removes ambiguity rather than manufacturing hardness.

## Limitations

- Provenance is feature-history, not a recorded defect: honest, but the
  case's "historical failure" claim is weaker than the F-* incident cases;
  the synthetic controls carry the discriminating burden. Recorded in
  `provenance.md` already; not a blocker for a synthetic Mode A case.
- Fixture expectations were hand-verified, not re-derived by an
  independent scripted simulator; fourteen small traces checked one by
  one.

## Decision

**Ready.** No contract ambiguity, scope-ownership error, grader defect,
fixture error or isolation violation was found. `case.json` is promoted to
`status: "ready"` in this review's PR; recorded identities are unchanged.
No model result or admission implication follows — eligibility stays with
#84/#85.
