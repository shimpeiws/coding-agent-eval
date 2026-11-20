# Independent readiness review — 2026-11-02

Review under #98 of the implementation delivered by #91 and merged in #99.
Reviewer: Devin agent run for #98, independent of the #91 implementation
(which was authored by a separate Codex run). This document records the
materials examined, the findings, the source-access limits and the readiness
decision. It is not a model trial and makes no claim about model behavior.

## Materials examined

- `docs/candidates/incident-stock.md` (stock A, F-008, PR #111 entry and the
  reserve-implementation amendment)
- `task.md`, `requirements.md`, `provenance.md`, `validation.md`,
  `controls/README.md`, `case.json`
- `grader/src/index.ts`, `grader/src/fixtures.ts` (all twenty literal traces),
  `grader/src/invariants.ts`
- `workspace/` (types, fake clock, throwing starter, public tests)
- `controls/reference`, `controls/alternative` and all nine defect overlays
- `scripts/lib/lifecycle-budget-escalation.test.ts` (the regression that
  grades every control, the starter and a clean replay)

## Findings

Contract sufficiency. `task.md` makes the previously implicit charging policy
explicit and public: one captured lifecycle deadline, attempt deadlines that
include preparation and are capped by it, reservations as admission bounds
rather than expenses, receipt-only charging with per-lifecycle id uniqueness
(including timed-out and fatal dispatches), free pre-dispatch failures,
declared tier escalation and the ordered stop conditions. The half-open
deadline semantics ("a result arriving at a deadline is late") is stated, not
hidden. These are labeled synthesized rules, not asserted upstream policy —
matching what the issue requires.

Requirement map. Every grader assertion is a public observable: the literal
prepare/dispatch context trace (attempt number, tier, absolute deadline,
reservation), the report fields, actual elapsed fake time and caller-input
immutability. Group tags are full-trace conformance checks, not separate
causal failures; `requirements.md` states this correctly. Projection accepts
additional report/context fields, so legitimate report extensions pass.

Traces re-derived. All twenty literal traces were re-simulated by an
independent implementation written from `task.md` text only — not by either
control and not by the grader. Every expected report, prepared-context list
and dispatched-context list matches exactly. The re-derivation covers the
precedence subtleties: lifecycle expiry before attempt-limit before cost,
deadline arrival overriding `fatal`/`success`, receipts charged before
outcome handling, last-tier reuse, and zero-time/zero-attempt/exact-budget
boundaries.

Probes. The executor probes own the clock, clamp requested durations to the
supplied deadline without rewinding time, record contexts and reject
callbacks beyond the literal trace — so an incorrect deadline or extra
callback produced by a submission is detected directly rather than inferred.
The INV-7 check replays identical receipt ids under a fresh epoch and ledger,
catching module-level state shared across calls.

Controls. The reference (mutable attempt loop, incremental dedup ledger) and
the structurally distinct alternative (immutable recursive fold, spend derived
from the receipt map) both pass all seven invariants and the public tests in
fresh staged workspaces. Each of the eight single-mechanism overlays builds,
imports, passes the public tests and fails its declared target in
`controls/README.md`; the combined defect fails INV-1 and INV-3. The pristine
starter builds, imports and fails by judged invariants (INV-1..INV-7), not by
a grader/import/runtime error.

Reproduction. Executed 2026-11-02 in worktree `issue-97-agent` (Node 24).
The deterministic checks below ran on the base commit `a9aa656`; the task,
workspace and grader bytes under review are identical on the promotion
commit (recorded identities, last row). The controls gate and `npm test`
ran on the promotion tree with `status: "ready"` applied:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/lifecycle-budget-escalation.test.js` | 13/13 subtests pass; every control public-builds, each defect fails its named target, starter judged failure, clean reference replay reproducible, stage identities unchanged |
| `npm run check:isolation -- lifecycle-budget-escalation` | no findings |
| `npm run check:isolation -- lifecycle-budget-escalation --dir <prepared>` | no findings |
| Independent trace re-derivation (scripted, from `task.md` only) | 20/20 traces exact |
| Recorded identities (task.md SHA-256, workspace/grader tree digests) | still exact against `validation.md` |

Source fidelity. The accessible sources are the #82 stock ledger and the case
itself; no upstream revision, execution trace or invoice is available in this
pass. The ledger records the mechanism as per-attempt deadlines and
escalation accounting violating lifecycle time or cost limits across retries
and pre-dispatch failures. The case grades exactly those ownership
boundaries: INV-1/INV-2 for parent versus attempt time, INV-3..INV-5 for
admission versus billable work, INV-6 for the declared escalation and stop
rules, INV-7 for per-call ownership. `provenance.md` already states plainly
that the charging rules are synthesized and not independently verified
upstream; this review does not treat them as historical facts.

Practical relevance and expert difficulty. Budget ownership across retries,
reservation-versus-charge confusion, deadline renewal and missing escalation
are realistic expert accounting defects; identifying which budget owns each
boundary is the retained difficulty. The explicit contract removes ambiguity
rather than manufacturing hardness; a frontier model may solve it, which the
case record already anticipates.

## Source-access limits

Primary upstream evidence for F-008/PR #111 is private and was not
retrievable in this pass; the original charging policy remains unverified by
construction and is labeled as such. The human author's confirmation — called
for by the acceptance criteria — could not be produced by an agent run and is
recorded as the remaining limit rather than asserted. The decision below is
the reviewer's independent verdict on the accessible material and stands to
be reverted if the maintainer requires their own confirmation.

## Decision

**Ready.** The review found no contract ambiguity, incorrect budget
ownership, grader defect, fixture error or isolation violation.
`case.json` is promoted to `status: "ready"`, the recorded identities are
unchanged, and the case is handed to #84 for a separately frozen measurement
plan. Full-trace invariant groups remain downstream observations, not
independent causal failures. No model result or hackathon admission is
presumed.
