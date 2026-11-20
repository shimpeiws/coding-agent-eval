# Maintainer controls

All overlays replace only `src/sweep.ts` on a fresh public workspace. None
is an agent submission or historical measurement. The grader never imports
these files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | Disposition table: protected set, per-class criterion map, precondition gate | none |
| alternative | Per-disposition transition functions selected by dispatch table | none |
| defective | Reclaims every record as "superseded"; no protection, criteria, precondition or fault handling | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| defective-quarantine-bypass | A cleanup-pending path reclaims quarantined records while sibling protections hold | INV-1 |
| defective-reclaim-nothing | Keeps every record; dead state is never collected | INV-2, INV-4 |
| defective-destroy-on-flag | Reclaims any record carrying the cleanup flag regardless of disposition or criterion | INV-1, INV-3, INV-6 |
| defective-abort-on-fault | Lets an `examine` throw propagate, aborting the whole sweep | INV-5 |
| defective-no-precondition | Reclaims resource-gated records without checking existence | INV-4 |

`defective` covers the destroy-everything failure shape;
`defective-quarantine-bypass` covers the observed incident where a new
cleanup path lacked the quarantine exemption its siblings had;
`defective-reclaim-nothing` covers the opposite direction where dead
records accumulate and occupy capacity. The targeted root integration
test pins these signatures, the unimplemented starter's judged failure,
public tests for both correct designs and clean reference replay.
Ordinary controls skip this draft until author review.
