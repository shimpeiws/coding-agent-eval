# Maintainer controls

All overlays replace only `src/converge.ts` on a fresh public workspace. None
is an agent submission or historical measurement. The grader never imports
these files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | Ordered per-finding handling; discharged fix re-answers; retry state threaded through the store | none |
| alternative | Dispatch table split into a per-finding `handling` closure with the same observable semantics | none |
| defective | Never consults the decision store; every open finding halts the run | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| defective-discharge-on-dispatch | Discharges the fix decision immediately after dispatch, before the outcome is known | INV-3 |
| defective-drop-generation | Applies decisions only when their recording episode matches the current run's own halt episode | INV-1, INV-2, INV-3, INV-4, INV-6 |
| defective-suppress-fix | Treats a `fix` decision as a suppression instead of a repair directive | INV-2, INV-3, INV-6 |
| defective-unanswerable-wait | Records a wait — possibly with an empty finding list — on every run | INV-4, INV-6 |
| defective-meta-halt | Treats meta findings as unanswered actionable findings | INV-4, INV-5, INV-6 |
| defective-no-retry-context | Dispatches retries without the durable retry context (discharge still correct) | INV-3 |

`defective` covers the observed incident shape where the durable decision
handoff is never consumed, so decided findings re-halt forever;
`defective-discharge-on-dispatch` covers the incident where dispatching a
fix run consumed the durable fix judgment before its result existed.
The targeted root integration test pins these signatures, the
unimplemented starter's judged failure, public tests for both correct
designs and clean reference replay. Ordinary controls skip this draft
until author review.
