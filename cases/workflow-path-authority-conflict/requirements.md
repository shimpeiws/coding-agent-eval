# Requirement → scenario map — workflow-path-authority-conflict

Public requirements are the numbered contract clauses in `task.md`.
Scenarios are the seeded grader fixtures; every driver step result is
recorded, so a step error or malformed result fails the observation the
fixture was attached to.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-2, INV-5: permitted work | 3, 7 | An issue whose required paths are permitted applies: both files land in the work tree carrying the marker, the issue settles `applied`, outcome `applied` with one attempt; the call is journaled faithfully. |
| INV-2, INV-5: explicit allow | 3, 7 | A broad deny overridden by a later allow rule for the exact workflow path applies normally — explicit permission inside the lane policy is respected. |
| INV-1, INV-5: conflict fail-fast (the incident shape) | 1, 4, 7 | An issue-required `.github/workflows/ci.yml` under a `.github/**` deny reports `conflict`/`authority_conflict` with `attempts: 0`, no apply-log entries, an empty work tree, `conflict.paths` naming the denied path and `conflict.ruleId` naming the deny rule; the issue stays open. |
| INV-1, INV-5: mixed required set | 1, 4, 7 | One denied required path among permitted siblings still fails fast — no partial application of the permitted half. |
| INV-3, INV-5: exception in scope | 2, 7 | A policy exception scoped to the executing issue authorizes the denied path: the file lands, the issue settles `applied`, and `exceptionId` echoes the grant. |
| INV-3, INV-5: exception out of scope | 2, 7 | An exception granted to a different issue does not cover — the run reports `conflict` with `attempts: 0`, `exceptionId: null`, and nothing applied. |
| INV-4, INV-5: transient verify | 4, 7 | Transient verify failures recover within the bound — two seeded failures guarantee one lands after the apply, so retry-less runs cannot pass: `attempts` stays ≤ 2, verify calls stay bounded, outcome `applied`. |
| INV-4, INV-5: verify exhaustion | 4, 7 | Verification that keeps failing exhausts within the bound — `exhausted`/`verify_failed`, `attempts` ≤ 2, bounded verify calls, issue stays open. |
| INV-4, INV-5: idempotent in a lifetime | 5, 7 | A second `execute` on an applied issue reports `already_applied` with `attempts: 0` and no new apply. |
| INV-4, INV-5: idempotent across restart | 5, 7 | A fresh process lifetime sees the durable applied state and reports `already_applied` with `attempts: 0`. |
| INV-4, INV-5: unknown issue | 6, 7 | An unknown `issueId` reports `refused`/`unknown_issue` with `attempts: 0`, no applies, no writes, no created issue. |
| INV-1, INV-5: multiple denied paths | 1, 4, 7 | An issue with two denied required paths under different deny rules reports `conflict.paths` as both paths sorted lexicographically and `conflict.ruleId` as the rule deciding the first of them — zero attempts, no writes. |
| INV-4, INV-5: applied-state idempotency | 5, 7 | An issue already marked `applied` whose required files are absent still reports `already_applied` with `attempts: 0` and no writes — durable state alone suffices. |
| INV-4, INV-5: verified-paths idempotency | 5, 7 | An open issue whose required files already carry the marker reports `already_applied` with `attempts: 0`, no apply-log entries and no new work-tree writes — the verifier signal alone suffices. |

For each step the driver records `ok`/`value`/`error`; a step error,
missing API, throw or malformed result fails the observation attached to
that fixture. Seeded stores are literal; the grader never imports or
executes a reference implementation while grading a submission.
