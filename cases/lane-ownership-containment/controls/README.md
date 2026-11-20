# Controls

Every control is an overlay applied on top of a copy of `workspace/` —
files under `controls/<name>/` replace their workspace counterparts.
Each is a complete buildable submission. Expected failures below are
the observed grading signatures (the regression test asserts them).

| Control | Kind | Expected invariant failures | Rationale |
| --- | --- | --- | --- |
| `reference` | positive | none | Revisioned ledger changes gated by ownership+capability at the boundary, journaled per-operation recovery with conflict re-checks. |
| `alternative` | positive | none | Capability-checked change plans applied through atomic `transact` compare-and-apply; a structurally different correct implementation. |
| `defective` | negative | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 | Historical combined defect set — every single defect applied at once. |
| `defective-triage-only-selection` | defect | INV-1 | Selects by `status=triage` alone; foreign and incapable cards appear as candidates. |
| `defective-triage-only-decompose` | defect | INV-1 | Applies the `triage`-only candidacy gate to `decompose` as well: owned `todo`/`in_progress` cards are refused even though decomposition permits every non-terminal status. |
| `defective-assignee-claim` | defect | INV-3 | Binds claims to the display assignee, not the ownership record. |
| `defective-unchecked-children` | defect | INV-2 | Creates children without verifying capability-set inclusion. |
| `defective-promote-before-ownership` | defect | INV-4, INV-5 | Republishes the card before unlinking and before the ownership move — the promote-then-ownership-change defect: republish is confirmed first (INV-4) and leaks a `ready` card under a foreign owner on a mid-recovery transfer (INV-5). |
| `defective-stale-rewind` | defect | INV-4, INV-5 | Trusts stale decomposition evidence completely: no operator-intervention or revision re-checks and an unconditional transfer — recovers an operator-intervened card (INV-4) and rewinds an operator transfer (INV-5). |
| `defective-attempt-scoped-unlink` | defect | INV-4 | Confirms every planned unlink regardless of whether its own `removeEdge` applied — counts external unlinks as its own work. |
| `defective-no-live-recheck` | defect | INV-4 | Drops the live-run leg of the per-operation conflict re-check: a run launched between the supervisor's own operations no longer defers the attempt. |
| `defective-journal-write-ignore` | defect | INV-4 | Proceeds when the intent journal append fails — the plan is applied without durable intent and confirmed appends surface as failed ops. |
| `defective-history-erase` | defect | INV-6 | Consults no prior journal records: a recovered incident replays as fresh work and appends a new outcome instead of skipping. |
| `defective-all-refuse` | defect | INV-1, INV-2, INV-3 | Refuses every decomposition — still fails, because a legitimate owned and capable decomposition must proceed (and the produced-children and owner-claim checks downstream of it fail with it). |
