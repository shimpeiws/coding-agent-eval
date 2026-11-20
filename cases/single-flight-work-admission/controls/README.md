# Maintainer controls

All overlays replace only `src/admit.ts` on a fresh public workspace. None
is an agent submission or historical measurement. The grader never imports
these files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | Ordered decision table: override → live-item occupancy → liveness → mint | none |
| alternative | Occupant collection pass over the inventory plus liveness, then a single issue/refuse branch | none |
| defective | Always mints; no occupancy check, no liveness check, no audit | INV-1, INV-3, INV-5, INV-6 |
| defective-key-match | Dedups by mint key or group label instead of subject identity | INV-1, INV-6 |
| defective-dead-counts | Counts every inventory record as occupying, including dead statuses | INV-2 |
| defective-lane-blind | Never consults the foreign-driver liveness port | INV-3 |
| defective-lane-wide | Matches occupants by subject across all scopes | INV-4 |
| defective-silent-override | Override mints without recording the audit event | INV-5 |

`defective` covers the observed incident shape where no cross-producer
dedup exists at all — parallel implementations minted for one subject —
and the silent-escape side of the same failure. `defective-key-match`
covers dedup keyed on producer-scoped labels, `defective-lane-blind` the
lane-blind replan that raced foreign-driver work, and
`defective-dead-counts`/`defective-lane-wide` the two inventory
accounting directions (dead records occupying, other scopes
occupying). The targeted root integration test pins these signatures,
the unimplemented starter's judged failure, public tests for both
correct designs and clean reference replay. Ordinary controls skip this
draft until author review.
