# Maintainer controls

Each overlay replaces only `src/run.ts` on a fresh public workspace.
Controls are synthetic diagnostics, not model submissions. The grader never
imports them while evaluating submitted code.

| Control | Mechanism / deliberate defect | Required detection |
| --- | --- | --- |
| reference | Acquire once, fence every write, release in `finally` | pass all six invariants |
| alternative | Fold the plan through a gating publisher object; stop on first failed send | pass all six invariants |
| defective | Write the first plan entry before acquiring, then publish the denied run's own error | INV-1 and INV-2 fail |
| defective-write-before-admission | Emit the in-progress write before `acquire` | INV-1 fails |
| defective-denied-publishes-error | On denial, publish the run's own error to the shared surface | INV-2 fails |
| defective-no-release | Never release the acquired admission | INV-5 fails |
| defective-no-fencing | Publish the whole plan with no liveness check | INV-4 fails |
| defective-disable-all | Refuse every attempt regardless of admission | INV-3 fails |
| defective-diag-to-surface | Report refusal/loss on the shared surface instead of diagnostics | INV-2 fails |
| defective-stale-write-after-release | Release before the last planned write | INV-1 fails |

The root regression compiles/imports and runs public component tests for all
controls, asserts each target failure, and checks the pristine starter and
reference replay. A defect may also fail other trace groups; this table names
required targets, not isolated causal signatures.
