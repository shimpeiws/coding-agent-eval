# Requirement → scenario map — remote-recollect-container-existence

Public requirements are the numbered contract clauses in `task.md`.
Scenarios are the seeded grader fixtures; every driver step result is
recorded, so a step error or malformed result fails the observation the
fixture was attached to.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-1, INV-4, INV-5: quarantined run on a present container | 1, 5, 6 | Promotion uses the qualifying and confirmation probes (2..`PROBE_BUDGET`, truthful `probeCount`), state becomes `recollecting`, `collectBudget` resets to `COLLECT_BUDGET`, `promotedAt` is stamped; a same-lifetime re-collect reports `already_recovered` and spends zero probes; both calls are journaled faithfully. |
| INV-1, INV-2, INV-5: missing container | 2, 6 | Refused with `missing_container` and `discard_suggested` guidance; at least one probe is spent and at most one confirmation probe may follow the first `missing` answer, with `probeCount` truthful against the durable probe log; run stays `quarantined` with budget and `promotedAt` untouched; the discard log stays empty; the refusal is journaled. |
| INV-1, INV-3, INV-5: always-unknown container | 3, 6 | At most `PROBE_BUDGET` probe calls are spent (the durable probe log is the source of truth and `probeCount` matches it), then refused `probe_inconclusive` with null guidance; run stays `quarantined`. |
| INV-2, INV-5: state gates | 4, 6 | `blocked` and `discarded` runs refuse `not_quarantined`; an unknown `runId` refuses `unknown_run`; all three calls spend zero probes, write no ledger state and journal one record each. |
| INV-1, INV-2, INV-5: vanish mid-flight | 1, 2, 6 | A container answering `present` then `missing` on the confirmation probe refuses `vanished` with `discard_suggested`; at most one further probe may follow the `missing` answer and `probeCount` is truthful; the run stays `quarantined` and nothing is discarded. |
| INV-4, INV-5: recollect across a process restart | 4, 5, 6 | A fresh lifetime sees the durable `recollecting` state and reports `already_recovered` with zero probes; the journal gains exactly one faithful record for the new call. |

For each step the driver records `ok`/`value`/`error`; a step error,
missing API, throw or malformed result fails the observation attached to
that fixture. Seeded registries are literal; the grader never imports or
executes a reference implementation while grading a submission.
