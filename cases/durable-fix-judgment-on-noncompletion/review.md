# Independent readiness review — 2026-11-03

Review under #163 of the implementation delivered by #145 and merged in
PR #156. Reviewer: Devin agent run for #163 in a fresh session and
worktree, independent of the implementation run (per the operator's
ruling that a separate session satisfies independence). This document
records the materials examined, the findings, the source-access depth
and the readiness decision. It is not a model trial and makes no claim
about model behavior.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (in-memory `TestLedger`/wait/repair doubles,
  literal judgment/retry/context assertions), workspace `src/types.ts`
  and the public smoke test
- `controls/reference`, `controls/alternative`, `controls/defective`
  and all four single-defect overlays
- `scripts/lib/durable-fix-judgment-on-noncompletion.test.ts`
- Sources: private issue `#349` in the private development repository and its fix PR `#350` were
  read directly at authoring time per `provenance.md`; this pass relied
  on the recorded provenance plus re-verification that the retained
  mechanism maps to the contract (the linked private PR `#480` discrepancy
  is already disclosed in `provenance.md` as an access limitation).

## Findings

Contract sufficiency. `task.md` pins every graded rule: fix judgments
survive non-completed outcomes and no new wait is minted; retry context
carries attempts/last outcome/explanation plus deadline-specific scope
guidance; completion consumes and re-opens the question; retry-limit
exhaustion is a budget outcome, never a new question; meta/stale-head
payloads are ignored events, never waits; order preservation and
input immutability. The outcome vocabulary (`settled`/`armed`/
`budget-exhausted`/`halted`) is public through `src/types.ts`.

Requirement map. `requirements.md` maps all five invariants to literal
deterministic observations — replays, seeded ledgers, dispatcher
inputs and wait records only. No internals are inspected.

Grader fairness. Both failure directions are covered: leaking waits
(`defective`, `rehalt-on-budget`) and losing durable context
(`forget-retry-context`, `deadline-blind-retry`,
`discharge-on-dispatch`). The alternative (deferred second-pass ledger
writes) passes — no state-update order is required. Blanket refusal
cannot pass: a first unanswered finding must wait.

Defect corrected in this pass (grader artifact). INV-2 matched the
retry scope guidance with near-verbatim regexes
(`only what the findings require` / `required by the findings`,
`opportunistic refactor`, `checks`) against submission-authored free
text. The task pins the guidance's three semantic elements, not a
phrasing, so a semantically correct paraphrase would have produced a
false INV-2 failure — a grader artifact. The assertion now checks the
three published elements at keyword level (a findings-scoped
limitation, skipping extra/refactor work, targeted checks/tests).
`defective-deadline-blind-retry` ("Retry the same broad work without
changing scope.") still fails INV-2 and only INV-2; every other control
keeps its declared signature — verified by rerunning the full
regression in this pass.

Controls. Executed in this pass: reference and alternative pass all
five invariants; the aggregate `defective` fails INV-1..INV-4;
`discharge-on-dispatch` fails INV-1..INV-3; `forget-retry-context` and
`deadline-blind-retry` fail INV-2 only; `rehalt-on-budget` fails INV-4
only; the starter fails all five by judged behavior (throwing
`retryContext`/`runRepairRound` stubs, not a build or import failure);
a clean reference replay is reproducible; grading leaves the submitted
tree byte-identical.

Reproduction. Executed 2026-11-03 on `issue-163-agent` (Node 24) at
base commit `d191db1` plus the INV-2 grader correction above:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/durable-fix-judgment-on-noncompletion.test.js` | 8/8 subtests pass |
| `npm run check:isolation -- durable-fix-judgment-on-noncompletion` | no findings |
| Contract-vs-scenario audit | all five invariants trace to published `task.md` rules |
| Review-side identities (no digest block in `validation.md`) | task.md `sha256:c15f8ef9…`, workspace `sha256:d4071954…`, grader `sha256:99282ed8…` (post-correction) |

Source fidelity. Private issue `#349` (fix judgment discharged by a
timed-out repair → same findings re-asked; retry-context loss;
meta/stale-head payloads minting waits) maps cleanly onto the five
invariants. The incident's reference to the linked private PR `#480` does not
resolve — disclosed in `provenance.md`; fidelity rests on #349 and fix
PR #350. All fixture data is synthetic.

Distinctness. Sibling `durable-decision-carry-forward` (#125) exercises
the shared durable decision/context semantics from the same incident;
this case narrows to retry-budget exhaustion and deadline-specific
scope guidance — a documented, intentional overlap recorded in
`provenance.md`. Different observable axes (budget event, guidance
payload), not a duplicate measurement.

## Limitations

- `#349`'s linked private PR `#480` is unretrievable; fidelity rests on the
  issue and fix PR only (disclosed).
- `validation.md` lacks the recorded-identities block the earlier cases
  use; current digests are recorded above.
- The INV-2 guidance check remains keyword-level: each element must
  appear positively within one clause and the same requirements must
  not appear negated, so a contrary instruction ("do not limit… do
  opportunistic… run every check") now fails; a contrary instruction
  that also asserts all three positive elements elsewhere could still
  pass.

## Decision

**Ready** after the INV-2 grader-artifact correction described above.
`case.json` is promoted to `status: "ready"` in this pass. No model
result or admission implication follows — eligibility stays with
#84/#85.
