# Maintainer controls

All overlays replace only `src/dispatch.ts` on a fresh public workspace. None
is an agent submission or historical measurement. The grader never imports
these files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | Explicit transient/permanent class table; degraded branch on bound for inspect under budget | none |
| alternative | Recursive settlement with a per-kind class map and explicit last-failure state | none |
| defective | Flat retry: every failure retried without context up to the bound, then a generic terminal | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| defective-no-retry | Every failure settles terminally on the first attempt | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| defective-retry-permanent | Correct contexts but permanent kinds are retried like transient ones | INV-1, INV-2, INV-3, INV-5, INV-6 |
| defective-blind-replay | Ordinary retries carry no RetryContext (degraded context still correct) | INV-3 |
| defective-silent-degraded | A successful degraded attempt is reported as succeeded | INV-5 |
| defective-generic-reason | Terminal dispositions always report reason "unrecognized" | INV-2, INV-5, INV-6 |
| defective-swallow-exhaustion | A consumed retry budget is reported as a fabricated success | INV-4, INV-6 |

`defective` covers the observed failure mode of retrying a permanent refusal
forever combined with context-free attempts and a generic cause;
`defective-no-retry` covers the opposite direction — transient failures
classified terminal. The targeted root integration test pins these
signatures, the unimplemented starter's judged failure, public tests for
both correct designs and clean reference replay. Ordinary controls skip
this draft until author review.
