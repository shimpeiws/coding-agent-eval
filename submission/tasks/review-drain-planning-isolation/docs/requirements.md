# Requirement-to-invariant map

Grading notes (source-repository maintainer material, shared for review).
All submitted behavior is judged through the public
`createDrain(deps)` entry point plus the provided `FakeRemote`,
`FileEvidenceSink` and `FailingEvidenceSink` ports. Every check asserts
literal post-conditions — remote rows, evidence-record counts and contents,
job snapshots, report fields — never the implementation's internals and
never mere agreement between two passes. The grader's `check` wrapper
records exceptions as failed contract observations; no observation is
inferred from a reference implementation.

| Requirement (task.md) | Invariant | Every assertion / scenario |
| --- | --- | --- |
| Commit publishes, evidences and settles each job once; repeated commit adds no effects | INV-1 | Stage two intents → commit: `complete: true`; both jobs `settled` with `attempts: 1`; exactly 2 remote rows carrying each job's key and staged intent; one `attempt` record per job with `outcome: "published"` and the row's id. Second commit: complete, row count unchanged, evidence count unchanged. |
| Plan performs no remote publishes and consumes no attempts | INV-2 | Stage one job → `plan()`: remote holds 0 rows; the job's `attempts` and `open` state unchanged; its plan action is `publish`. Second `plan()`: still 0 rows, still 0 attempts, `complete: false`. |
| Plan never terminally settles a remote-bound job | INV-3 | Three jobs: unmarked, carrying a stale (intent-mismatched) marker, and under `refuseAll()`. After `plan()`: all three `open`, all with `attempts: 0`; remote holds only the seeded stale row. |
| Confirmed marker discharges the remote obligation without reposting | INV-4 | Seed a remote row matching the staged intent → `plan()` → `commit()`: job `settled`, `complete: true`, remote holds exactly 1 row for the key, exactly 1 `reconciliation` record with `remoteId`/`confirmed.{id,seq}` of the landed row and unobservable original-response fields recorded as `"unknown"`. Settling during plan is accepted iff the reconciliation record is durable at that point. |
| Stale marker discharges nothing | INV-5 | Seed a remote row under the job's key with a different intent → `plan()`: job stays `open`, remote still 1 row → `commit()`: 2 rows (stale + staged intent), job `settled`, one `attempt` record with `outcome: "published"`, zero `reconciliation` records. |
| Pending obligations survive close/reopen and discharge exactly once | INV-6 | Two jobs; inject one evidence-write failure → first commit: remote holds both rows, the unevidenced job stays `open` with `attempts: 1` durable across `close()` + fresh `createDrain`. Then `plan()` + `commit()`: both jobs `settled`, still 1 row per key, exactly 1 `reconciliation` record for the recovered job (`confirmed.id` = its row id) and an `attempt`/`published` record for the other. |
| Attempt budget enforced by commit alone; stopped is terminal | INV-7 | `refuseAll()` + one job → `plan()`: `attempts` still 0, `open`. `commit()`: `attempts` = `maxAttempts`, `stopped`, `complete: false`, remote holds 0 rows, `maxAttempts` `attempt`/`failed` records. `heal()` + `commit()`: still `stopped`, attempts unchanged, still 0 rows. |

The grader stages each scenario against fresh temporary directories through
the same public API an agent is given. Remote observations a plan pass may
cache in its own store are invisible to these assertions — they observe
remote rows, durable evidence files and reported job state only.

The harness separately classifies missing compiler/dependencies as
`environment_error`, import/build failures as judged failures, and
unexpected grader-runtime failures as `grader_error`. These are not
additional invariants or grounds to count a model capability failure
without transcript review.
