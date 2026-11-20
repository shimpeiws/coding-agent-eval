# Maintainer controls

Each overlay replaces only `src/operation.ts` on a fresh public workspace.
Controls are synthetic diagnostics, not model submissions. The grader never
imports them while evaluating submitted code.

| Control | Mechanism / deliberate defect | Required detection |
| --- | --- | --- |
| reference | Borrow lazily before the first step, restore in `finally`, hand-off clears the borrow | pass all seven invariants |
| alternative | Cursor loop over steps, lease record settled through a single `settle` exit | pass all seven invariants |
| defective | Process-wide borrow ledger released by whichever scope exits first; no restore on abort; hand-off deactivates | INV-1, INV-2 and INV-4 fail |
| defective-lost-restore-on-fault | Restore only on the completed path; aborts leak the borrow | INV-1 fails |
| defective-nested-release | Shared ledger: an exiting scope deactivates units any scope borrowed | INV-2 fails |
| defective-restore-before-use | Deactivate the borrow right before `use` work runs | INV-3 fails |
| defective-handoff-restore | Hand-off records the transfer but also deactivates | INV-4 fails |
| defective-double-restore | Unconditional "safety" deactivate on every exit | INV-5 fails |
| defective-never-activates | Work runs against an idle unit; nothing is borrowed or restored | INV-3 fails |
| defective-refuse-all | Refuse every operation outright | INV-6 fails |

The root regression compiles/imports and runs public component tests for all
controls, asserts each target failure, and checks the pristine starter and
reference replay. A defect may also fail other trace groups; this table names
required targets, not isolated causal signatures.
