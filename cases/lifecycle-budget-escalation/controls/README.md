# Maintainer controls

Each overlay replaces only `src/lifecycle.ts` on a fresh public workspace.
Controls are synthetic diagnostics, not model submissions. The grader never
imports them while evaluating submitted code.

| Control | Mechanism / deliberate defect | Required detection |
| --- | --- | --- |
| reference | Mutable attempt loop with one start epoch and incremental deduplicated receipt ledger | pass all seven invariants |
| alternative | Immutable recursive state fold; derive spend from the receipt map and retain one expiry | pass all seven invariants |
| defective | Renew lifecycle time and monetary admission budget on retry | INV-1 and INV-3 fail |
| defective-time-reset | Calculate lifecycle deadline from the current attempt instead of original start | INV-1 fails |
| defective-budget-reset | Compare each reservation with the initial budget instead of remaining money | INV-3 fails |
| defective-double-charge | Charge repeated receipt ids again | INV-4 fails |
| defective-pre-dispatch-charge | Charge a tier reservation for failed preparation with no dispatch | INV-5 fails |
| defective-renew-attempt | Give dispatch a new attempt timeout after preparation | INV-2 fails |
| defective-infer-charge | Treat a receipt-free dispatch as spending its reservation | INV-4 fails |
| defective-drop-timeout-charge | Ignore explicit bills from a timed-out dispatch | INV-4 fails |
| defective-no-escalation | Always use the first tier | INV-6 fails |

The root regression compiles/imports and runs public component tests for all
controls, asserts each target failure, and checks the pristine starter and
reference replay. A defect may also fail other full-trace groups; this table
names required targets, not isolated causal signatures. `npm run controls`
grades every row now that the case is `ready`.
