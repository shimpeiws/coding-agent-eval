# Maintainer controls

All overlays replace only `src/stage.ts` on a fresh public workspace. None
is an agent submission or historical measurement. The grader never imports
these files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | Pipeline: contract check → fetch all declared inputs → execute → verify all produced effects on head → derive verdict → export | none |
| alternative | Imperative runner with early-exit branches and a shared `conclude` evidence path | none |
| defective | No inputs, no verification, trusts the executor's claim, no contract check, no evidence export | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| defective-input-partial | Fetches all declared inputs but delivers only the first to execute | INV-1 |
| defective-stale-head | Accepts `verified` without requiring the effect to have landed on the job's head | INV-2 |
| defective-claim-verdict | Reports the executor's self-asserted verdict without verifying effects (fabricates head bindings) | INV-2, INV-3, INV-6 |
| defective-no-canonical | Skips the boundary-record contract check | INV-4 |
| defective-no-evidence | Never calls the evidence export | INV-5 |
| defective-weak-report | Success reports carry no effect list; failure reports name a generic cause | INV-6 |

`defective` covers the observed incident shape where an alternate
executor reported a fix that never reached the head — claim without
verified effect or evidence. `defective-input-partial` covers the
input-side parity gap, `defective-stale-head` the stale-head acceptance,
and `defective-claim-verdict` the self-asserted verdict. The targeted
root integration test pins these signatures, the unimplemented starter's
judged failure, public tests for both correct designs and clean
reference replay. Ordinary controls skip this draft until author review.
