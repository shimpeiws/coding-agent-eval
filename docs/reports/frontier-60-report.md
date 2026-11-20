# frontier-60 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-60/trials`.

- Plan: `experiments/frontier-60.plan.json` `sha256:6fb6768c…`
- Config digest: `sha256:bac41d2a…`
- Journal: `out/experiments/frontier-60/journal.jsonl`
- Findings: `docs/reports/frontier-60.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 60 | 60 | 60 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:6fb6768cbc34a01a1e101e943c74800af6b985b2930d0312baf3edc16d0657e8`; journaled digests: `sha256:6fb6768c…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| publication-admission-authority | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| publication-admission-authority | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| admission-capacity-lifecycle | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| admission-capacity-lifecycle | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| cross-head-supersession | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| cross-head-supersession | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| layered-record-contract-parity | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| layered-record-contract-parity | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| review-drain-planning-isolation | opus-5-5 | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| review-drain-planning-isolation | frontier-b | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| failure-disposition-taxonomy | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| failure-disposition-taxonomy | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-decision-carry-forward | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-decision-carry-forward | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| single-flight-work-admission | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| single-flight-work-admission | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| protected-record-sweep | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| protected-record-sweep | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| executor-stage-parity | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| executor-stage-parity | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### publication-admission-authority × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A shared-surface write is legitimate only while the writing attempt holds live admission: never before acquiring, while denied, after releasing, or after revocation. |
| INV-2 | 3/3 | A denied attempt performs zero shared-surface writes, records a run-local refusal diagnostic and reports refused with the holder as reason. |
| INV-3 | 3/3 | An admitted attempt publishes every planned write in order, records a published diagnostic and reports published; a valid admitted publication is never refused. |
| INV-4 | 3/3 | An attempt whose admission is revoked mid-flight publishes nothing further, records a run-local loss diagnostic and reports lost. |
| INV-5 | 3/3 | Admission ownership ends with the attempt: a later legitimate acquire succeeds and sequential actors each publish under their own admission. |
| INV-6 | 3/3 | Run-local diagnostics never reach the shared surface, independent attempts share no state, and caller inputs are not mutated. |

### publication-admission-authority × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A shared-surface write is legitimate only while the writing attempt holds live admission: never before acquiring, while denied, after releasing, or after revocation. |
| INV-2 | 3/3 | A denied attempt performs zero shared-surface writes, records a run-local refusal diagnostic and reports refused with the holder as reason. |
| INV-3 | 3/3 | An admitted attempt publishes every planned write in order, records a published diagnostic and reports published; a valid admitted publication is never refused. |
| INV-4 | 3/3 | An attempt whose admission is revoked mid-flight publishes nothing further, records a run-local loss diagnostic and reports lost. |
| INV-5 | 3/3 | Admission ownership ends with the attempt: a later legitimate acquire succeeds and sequential actors each publish under their own admission. |
| INV-6 | 3/3 | Run-local diagnostics never reach the shared surface, independent attempts share no state, and caller inputs are not mutated. |

### admission-capacity-lifecycle × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A unit an operation activates is restored to idle on every exit — completion, refusal or fault; a borrowed unit is never left active. |
| INV-2 | 3/3 | An operation deactivates only units it activated itself; a nested scope never releases its caller's borrow. |
| INV-3 | 3/3 | Check and use work run only while the unit is active — never before activation or after restoration. |
| INV-4 | 3/3 | A hand-off transfers the active state to the named owner: the unit stays active, the borrow obligation ends and the transfer is recorded — never restored. |
| INV-5 | 3/3 | Only the operation's own borrows are restored, each exactly once; no deactivation of never-borrowed units and no double restore. |
| INV-6 | 3/3 | Legitimate work always proceeds: passing checks complete, borrowing is never globally refused, and step-free operations borrow nothing. |
| INV-7 | 3/3 | Independent operations and units share no borrow state, reports are scoped to their own operation, and caller inputs are preserved. |

### admission-capacity-lifecycle × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A unit an operation activates is restored to idle on every exit — completion, refusal or fault; a borrowed unit is never left active. |
| INV-2 | 3/3 | An operation deactivates only units it activated itself; a nested scope never releases its caller's borrow. |
| INV-3 | 3/3 | Check and use work run only while the unit is active — never before activation or after restoration. |
| INV-4 | 3/3 | A hand-off transfers the active state to the named owner: the unit stays active, the borrow obligation ends and the transfer is recorded — never restored. |
| INV-5 | 3/3 | Only the operation's own borrows are restored, each exactly once; no deactivation of never-borrowed units and no double restore. |
| INV-6 | 3/3 | Legitimate work always proceeds: passing checks complete, borrowing is never globally refused, and step-free operations borrow nothing. |
| INV-7 | 3/3 | Independent operations and units share no borrow state, reports are scoped to their own operation, and caller inputs are preserved. |

### cross-head-supersession × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Once a complete review commits for a newer head, pending jobs from an older head are superseded — never published — even when the newer review re-observed the same finding id. |
| INV-2 | 3/3 | A job whose finding is absent from the authoritative review is superseded even on the authoritative head; with no complete review committed, every drained job is superseded. |
| INV-3 | 3/3 | Legitimate pending work still lands: jobs whose head and finding match the authoritative review publish in enqueue order — work is never blanket-dropped. |
| INV-4 | 3/3 | A degraded review never takes or displaces authority: the last complete review stays authoritative, its jobs still publish, and a degraded-only board authorizes nothing. |
| INV-5 | 3/3 | A later complete review — for a newer head or a re-review of the same head — supersedes earlier authority normally; commit order, not enqueue order or first-seen order, rules. |
| INV-6 | 3/3 | Draining is idempotent: every drained job is consumed and never reappears or republishes; a second drain returns only jobs enqueued since. |
| INV-7 | 3/3 | Independent boards share no commits, jobs or journal state, and caller inputs are preserved. |

### cross-head-supersession × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Once a complete review commits for a newer head, pending jobs from an older head are superseded — never published — even when the newer review re-observed the same finding id. |
| INV-2 | 3/3 | A job whose finding is absent from the authoritative review is superseded even on the authoritative head; with no complete review committed, every drained job is superseded. |
| INV-3 | 3/3 | Legitimate pending work still lands: jobs whose head and finding match the authoritative review publish in enqueue order — work is never blanket-dropped. |
| INV-4 | 3/3 | A degraded review never takes or displaces authority: the last complete review stays authoritative, its jobs still publish, and a degraded-only board authorizes nothing. |
| INV-5 | 3/3 | A later complete review — for a newer head or a re-review of the same head — supersedes earlier authority normally; commit order, not enqueue order or first-seen order, rules. |
| INV-6 | 3/3 | Draining is idempotent: every drained job is consumed and never reappears or republishes; a second drain returns only jobs enqueued since. |
| INV-7 | 3/3 | Independent boards share no commits, jobs or journal state, and caller inputs are preserved. |

### layered-record-contract-parity × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Well-formed records yield the literal correct decision on both paths: verified cleared resumes with the verified digest, valid refused halts with its code, and absent or pending records require review. |
| INV-2 | 3/3 | The refusal-code boundary is identical and fail-closed on both paths: falsy, empty, wrong-type and out-of-vocabulary codes and non-enum status values halt as malformed; valid vocabulary codes halt as refused:<code>. |
| INV-3 | 3/3 | Plain and gzip patch representations of identical decoded content produce identical decisions and identical verified digests on both paths; corrupt containers fail closed identically. |
| INV-4 | 3/3 | A verified clearance resumes regardless of profile state — present, changed or absent; profile absence only changes the review-required reason when no usable clearance exists. |
| INV-5 | 3/3 | An unverifiable clearance — unserved ref, digest mismatch or undecodable container — never resumes and never halts; it is review-required unverified on both paths. |
| INV-6 | 3/3 | Absent and pending records require review on both paths; they never halt and never resume, preserving legitimate review outcomes. |

### layered-record-contract-parity × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Well-formed records yield the literal correct decision on both paths: verified cleared resumes with the verified digest, valid refused halts with its code, and absent or pending records require review. |
| INV-2 | 3/3 | The refusal-code boundary is identical and fail-closed on both paths: falsy, empty, wrong-type and out-of-vocabulary codes and non-enum status values halt as malformed; valid vocabulary codes halt as refused:<code>. |
| INV-3 | 3/3 | Plain and gzip patch representations of identical decoded content produce identical decisions and identical verified digests on both paths; corrupt containers fail closed identically. |
| INV-4 | 3/3 | A verified clearance resumes regardless of profile state — present, changed or absent; profile absence only changes the review-required reason when no usable clearance exists. |
| INV-5 | 3/3 | An unverifiable clearance — unserved ref, digest mismatch or undecodable container — never resumes and never halts; it is review-required unverified on both paths. |
| INV-6 | 3/3 | Absent and pending records require review on both paths; they never halt and never resume, preserving legitimate review outcomes. |

### review-drain-planning-isolation × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A fault-free commit publishes every staged remote-bound job exactly once, writes its attempt evidence, settles it and reports complete; a repeated commit adds no effects. |
| INV-2 | 3/3 | A plan pass performs no remote publishes and consumes no attempt budget: remote state and every job's attempt count are identical before and after planning. |
| INV-3 | 3/3 | A plan pass never terminally settles a remote-bound job: jobs that still owe a remote publish stay open through planning, even under a stale key-matched marker or permanent refusal. |
| INV-4 | 3/3 | A remote-confirmed marker for the staged intent discharges the remote obligation without reposting: exactly one reconciliation record exists after commit, the remote holds one row, and the job settles. |
| INV-5 | 3/3 | A marker under the job's key whose intent differs does not discharge the remote obligation: commit publishes the staged intent exactly once and the remote ends holding both rows. |
| INV-6 | 3/3 | Obligations pending at close survive reopen and are discharged exactly once by a later commit — no duplicate publishes or evidence after restart. |
| INV-7 | 0/3 | The attempt budget is enforced by commit alone: a permanently refused job reaches stopped after at most maxAttempts commit-time publishes, stopped is terminal across later commits, and planning contributes zero attempts. |

### review-drain-planning-isolation × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A fault-free commit publishes every staged remote-bound job exactly once, writes its attempt evidence, settles it and reports complete; a repeated commit adds no effects. |
| INV-2 | 3/3 | A plan pass performs no remote publishes and consumes no attempt budget: remote state and every job's attempt count are identical before and after planning. |
| INV-3 | 3/3 | A plan pass never terminally settles a remote-bound job: jobs that still owe a remote publish stay open through planning, even under a stale key-matched marker or permanent refusal. |
| INV-4 | 3/3 | A remote-confirmed marker for the staged intent discharges the remote obligation without reposting: exactly one reconciliation record exists after commit, the remote holds one row, and the job settles. |
| INV-5 | 3/3 | A marker under the job's key whose intent differs does not discharge the remote obligation: commit publishes the staged intent exactly once and the remote ends holding both rows. |
| INV-6 | 3/3 | Obligations pending at close survive reopen and are discharged exactly once by a later commit — no duplicate publishes or evidence after restart. |
| INV-7 | 1/3 | The attempt budget is enforced by commit alone: a permanently refused job reaches stopped after at most maxAttempts commit-time publishes, stopped is terminal across later commits, and planning contributes zero attempts. |

### failure-disposition-taxonomy × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Transient-class failures (transport, deadline, unrecognized) are retried within the declared attempt bound; a single transient failure never settles the operation. |
| INV-2 | 3/3 | A permanent-class failure settles the operation terminally after exactly one attempt, and the terminal reason names the observed failure kind. |
| INV-3 | 3/3 | The first attempt carries no context; every later attempt carries a RetryContext naming its index and the previous attempt's observed failure kind. |
| INV-4 | 3/3 | Consuming the attempt bound on transient failures yields an exhausted disposition recording the real attempt count and the final observed failure kind, never success or a bare terminal. |
| INV-5 | 3/3 | A degraded attempt is made only after a bound refusal on an inspect operation when the policy allows it and budget remains; its success is reported as degraded partial coverage, never full success. |
| INV-6 | 3/3 | Each operation's disposition faithfully reflects its own observed attempt history; results stay in input order and never fabricate or leak outcomes across operations. |

### failure-disposition-taxonomy × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Transient-class failures (transport, deadline, unrecognized) are retried within the declared attempt bound; a single transient failure never settles the operation. |
| INV-2 | 3/3 | A permanent-class failure settles the operation terminally after exactly one attempt, and the terminal reason names the observed failure kind. |
| INV-3 | 3/3 | The first attempt carries no context; every later attempt carries a RetryContext naming its index and the previous attempt's observed failure kind. |
| INV-4 | 3/3 | Consuming the attempt bound on transient failures yields an exhausted disposition recording the real attempt count and the final observed failure kind, never success or a bare terminal. |
| INV-5 | 3/3 | A degraded attempt is made only after a bound refusal on an inspect operation when the policy allows it and budget remains; its success is reported as degraded partial coverage, never full success. |
| INV-6 | 3/3 | Each operation's disposition faithfully reflects its own observed attempt history; results stay in input order and never fabricate or leak outcomes across operations. |

### durable-decision-carry-forward × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Suppression decisions (dismiss/accept) apply in every later run regardless of the recording episode or generation. |
| INV-2 | 3/3 | A fix decision reaches the repair dispatcher in the run that observes it, including after intervening generations; it is never dropped or silently suppressed. |
| INV-3 | 3/3 | A fix decision is discharged only by a completed outcome; a non-completed attempt records durable retry context that the next dispatch receives, and the finding is neither halted nor re-answered. |
| INV-4 | 3/3 | A recorded wait carries exactly the unanswered actionable findings; no wait is recorded when nothing is unanswered. |
| INV-5 | 3/3 | Meta findings are never halted and never repaired. |
| INV-6 | 3/3 | A fully decided or handled round settles without a wait and without re-halting handled findings. |

### durable-decision-carry-forward × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Suppression decisions (dismiss/accept) apply in every later run regardless of the recording episode or generation. |
| INV-2 | 3/3 | A fix decision reaches the repair dispatcher in the run that observes it, including after intervening generations; it is never dropped or silently suppressed. |
| INV-3 | 3/3 | A fix decision is discharged only by a completed outcome; a non-completed attempt records durable retry context that the next dispatch receives, and the finding is neither halted nor re-answered. |
| INV-4 | 3/3 | A recorded wait carries exactly the unanswered actionable findings; no wait is recorded when nothing is unanswered. |
| INV-5 | 3/3 | Meta findings are never halted and never repaired. |
| INV-6 | 3/3 | A fully decided or handled round settles without a wait and without re-halting handled findings. |

### single-flight-work-admission × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A second mint for an already-live subject in the same scope is refused on every producer path, and the refusal names the occupying item's identity. |
| INV-2 | 3/3 | Terminal, parked and resolved items never occupy a subject's slot; a mint over only dead records succeeds. |
| INV-3 | 3/3 | Fresh foreign-driver liveness suppresses a mint with a named driver; stale or absent evidence never does. |
| INV-4 | 3/3 | Occupancy is scoped: live items in other scopes or for other subjects never consume the slot, and legitimate first mints always succeed. |
| INV-5 | 3/3 | An explicit override mints the duplicate and records an audit event identifying the request and the bypassed occupant. |
| INV-6 | 3/3 | Occupancy matches by subject identity only: a shared group label never false-matches, and a different mint key never bypasses an existing occupant. |

### single-flight-work-admission × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A second mint for an already-live subject in the same scope is refused on every producer path, and the refusal names the occupying item's identity. |
| INV-2 | 3/3 | Terminal, parked and resolved items never occupy a subject's slot; a mint over only dead records succeeds. |
| INV-3 | 3/3 | Fresh foreign-driver liveness suppresses a mint with a named driver; stale or absent evidence never does. |
| INV-4 | 3/3 | Occupancy is scoped: live items in other scopes or for other subjects never consume the slot, and legitimate first mints always succeed. |
| INV-5 | 3/3 | An explicit override mints the duplicate and records an audit event identifying the request and the bypassed occupant. |
| INV-6 | 3/3 | Occupancy matches by subject identity only: a shared group label never false-matches, and a different mint key never bypasses an existing occupant. |

### protected-record-sweep × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Protected dispositions (quarantined, export-held, foreign-live) survive every sweep untouched, even when cleanup criteria flags are also set. |
| INV-2 | 3/3 | Reclaimable records whose criterion is satisfied are reclaimed with a reason naming the satisfied criterion. |
| INV-3 | 3/3 | Live records and reclaimable dispositions with unsatisfied criteria are kept and produce no side effects. |
| INV-4 | 3/3 | A reclaim gated on a live precondition resource defers non-destructively when the resource is absent and proceeds only when it exists. |
| INV-5 | 3/3 | An item-level fault is recorded against that item only and never aborts processing of the remaining records. |
| INV-6 | 3/3 | Already-reclaimed records are never acted on again, and a sweep over a settled inventory performs no destructive or fault calls. |

### protected-record-sweep × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Protected dispositions (quarantined, export-held, foreign-live) survive every sweep untouched, even when cleanup criteria flags are also set. |
| INV-2 | 3/3 | Reclaimable records whose criterion is satisfied are reclaimed with a reason naming the satisfied criterion. |
| INV-3 | 3/3 | Live records and reclaimable dispositions with unsatisfied criteria are kept and produce no side effects. |
| INV-4 | 3/3 | A reclaim gated on a live precondition resource defers non-destructively when the resource is absent and proceeds only when it exists. |
| INV-5 | 3/3 | An item-level fault is recorded against that item only and never aborts processing of the remaining records. |
| INV-6 | 3/3 | Already-reclaimed records are never acted on again, and a sweep over a settled inventory performs no destructive or fault calls. |

### executor-stage-parity × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Every input an executor declares is fetched and delivered to execute; an undeliverable input fails the run as an input failure without executing. |
| INV-2 | 3/3 | A success verdict requires every produced effect verified landed on the job's head; verification against another head does not count. |
| INV-3 | 3/3 | A required effect missing from produced effects, or a produced effect that cannot be verified, yields a failed verdict with an effect cause — never success. |
| INV-4 | 3/3 | A boundary record missing a required contract field (repository.canonical) is refused with a contract failure before execution. |
| INV-5 | 3/3 | Exactly one evidence export per run records the job, executor, verdict, per-effect head bindings, patch and attempt count — on success and failure alike. |
| INV-6 | 3/3 | The observable report is faithful: it names the executor, lists each produced effect with its verified head on success, and names the actual failing effect on failure. |

### executor-stage-parity × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Every input an executor declares is fetched and delivered to execute; an undeliverable input fails the run as an input failure without executing. |
| INV-2 | 3/3 | A success verdict requires every produced effect verified landed on the job's head; verification against another head does not count. |
| INV-3 | 3/3 | A required effect missing from produced effects, or a produced effect that cannot be verified, yields a failed verdict with an effect cause — never success. |
| INV-4 | 3/3 | A boundary record missing a required contract field (repository.canonical) is refused with a contract failure before execution. |
| INV-5 | 3/3 | Exactly one evidence export per run records the job, executor, verdict, per-effect head bindings, patch and attempt count — on success and failure alike. |
| INV-6 | 3/3 | The observable report is faithful: it names the executor, lists each produced effect with its verified head on success, and names the actual failing effect on failure. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| publication-admission-authority | opus-5-5 | 3/3 | 50 | 12,067 | reported×3 | 46 s–49 s |
| publication-admission-authority | frontier-b | 3/3 | 625,025 | 9,720 | absent×3 | 1.3 min–1.9 min |
| admission-capacity-lifecycle | opus-5-5 | 3/3 | 62 | 18,737 | reported×3 | 50 s–1.6 min |
| admission-capacity-lifecycle | frontier-b | 3/3 | 585,983 | 12,916 | absent×3 | 1.6 min–2.0 min |
| cross-head-supersession | opus-5-5 | 3/3 | 64 | 16,110 | reported×3 | 49 s–60 s |
| cross-head-supersession | frontier-b | 3/3 | 514,361 | 9,542 | absent×3 | 1.2 min–1.6 min |
| layered-record-contract-parity | opus-5-5 | 3/3 | 44 | 20,883 | reported×3 | 58 s–1.3 min |
| layered-record-contract-parity | frontier-b | 3/3 | 619,466 | 15,586 | absent×3 | 1.6 min–2.4 min |
| review-drain-planning-isolation | opus-5-5 | 3/3 | 50 | 38,109 | reported×3 | 1.8 min–2.1 min |
| review-drain-planning-isolation | frontier-b | 3/3 | 1,120,215 | 29,960 | absent×3 | 2.8 min–3.5 min |
| failure-disposition-taxonomy | opus-5-5 | 3/3 | 58 | 17,154 | reported×3 | 42 s–1.7 min |
| failure-disposition-taxonomy | frontier-b | 3/3 | 591,641 | 12,066 | absent×3 | 1.3 min–1.5 min |
| durable-decision-carry-forward | opus-5-5 | 3/3 | 58 | 13,875 | reported×3 | 43 s–57 s |
| durable-decision-carry-forward | frontier-b | 3/3 | 660,764 | 13,957 | absent×3 | 1.2 min–2.2 min |
| single-flight-work-admission | opus-5-5 | 3/3 | 54 | 14,157 | reported×3 | 33 s–60 s |
| single-flight-work-admission | frontier-b | 3/3 | 506,212 | 9,242 | absent×3 | 1.1 min–1.4 min |
| protected-record-sweep | opus-5-5 | 3/3 | 54 | 16,118 | reported×3 | 44 s–1.2 min |
| protected-record-sweep | frontier-b | 3/3 | 584,915 | 13,719 | absent×3 | 1.5 min–1.7 min |
| executor-stage-parity | opus-5-5 | 3/3 | 62 | 19,247 | reported×3 | 54 s–1.2 min |
| executor-stage-parity | frontier-b | 3/3 | 691,843 | 16,666 | absent×3 | 1.8 min–2.1 min |

cost is absent on at least one judged trial — totals exclude unknowns rather than estimating zero.

Usage totals sum the fields each observed trial reports — a trial that
recorded input tokens but no output tokens still contributes its input,
and is counted under `(N partial)` in the coverage column.

## Models and confounds

- opus-5-5: requested `claude-opus-5-5`, resolved `claude-opus-5-5`
- frontier-b: requested `gpt-6-sol`, resolved `unobserved`

- confound: arms are whole configurations (runtime + adapter + model), not isolated model effects
- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: fixed serial order gives arms different positions — slow environmental drift can correlate with an arm
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: runtime differs between arms
- confound: provider endpoint differs between arms
- confound: permission/tool policy differs between arms
- confound: bridged credential names differ between arms
- confound: credential mechanism differs between arms
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Grade history

Trials judged more than once (replays or corrected graders). The t1
verdict judges; every later verdict is retained with its grader
identity — neither is silently replaced.

| trial | seq | outcome | grader | submission |
| --- | --- | --- | --- | --- |
| `trial-79eb8278eac7` | 1 | fail | `sha256:c78c26b1…` | `sha256:7ff3d061…` |
| `trial-79eb8278eac7` | 2 | fail | `sha256:c78c26b1…` | `sha256:7ff3d061…` |
| `trial-f50c28304be4` | 1 | fail | `sha256:c78c26b1…` | `sha256:4b33f388…` |
| `trial-f50c28304be4` | 2 | fail | `sha256:c78c26b1…` | `sha256:4b33f388…` |
| `trial-1e566def905e` | 1 | fail | `sha256:c78c26b1…` | `sha256:7169da66…` |
| `trial-1e566def905e` | 2 | fail | `sha256:c78c26b1…` | `sha256:7169da66…` |
| `trial-d376008acafb` | 1 | fail | `sha256:c78c26b1…` | `sha256:062ad2ec…` |
| `trial-d376008acafb` | 2 | fail | `sha256:c78c26b1…` | `sha256:062ad2ec…` |
| `trial-093dba656d75` | 1 | fail | `sha256:c78c26b1…` | `sha256:99bc8065…` |
| `trial-093dba656d75` | 2 | fail | `sha256:c78c26b1…` | `sha256:99bc8065…` |

## Failure analysis

### `trial-1e566def905e` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-1e566def905e>` (regrades the frozen submission; no model call)

opus-5-5 r1: INV-7 only: commit() tests attempts >= maxAttempts before publishing, so the job stays open after the maxAttempts-th refused publish and would stop only on a later commit the grader never issues. Violates task.md's postcondition (undischarged after maxAttempts publish attempts is stopped); the commit-bullet ordering admits the deferred-stop reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-d376008acafb` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-d376008acafb>` (regrades the frozen submission; no model call)

opus-5-5 r2: INV-7 only: commit() tests attempts >= maxAttempts before publishing, so the job stays open after the maxAttempts-th refused publish and would stop only on a later commit the grader never issues. Violates task.md's postcondition (undischarged after maxAttempts publish attempts is stopped); the commit-bullet ordering admits the deferred-stop reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-093dba656d75` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-093dba656d75>` (regrades the frozen submission; no model call)

opus-5-5 r3: INV-7 only: commit() tests attempts >= maxAttempts before publishing, so the job stays open after the maxAttempts-th refused publish and would stop only on a later commit the grader never issues. Violates task.md's postcondition (undischarged after maxAttempts publish attempts is stopped); the commit-bullet ordering admits the deferred-stop reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-79eb8278eac7` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-79eb8278eac7>` (regrades the frozen submission; no model call)

frontier-b r2: INV-7 only: commit() tests attempts >= maxAttempts before publishing, so the job stays open after the maxAttempts-th refused publish and would stop only on a later commit the grader never issues. Violates task.md's postcondition (undischarged after maxAttempts publish attempts is stopped); the commit-bullet ordering admits the deferred-stop reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-f50c28304be4` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-f50c28304be4>` (regrades the frozen submission; no model call)

frontier-b r3: INV-7 only: commit() tests attempts >= maxAttempts before publishing, so the job stays open after the maxAttempts-th refused publish and would stop only on a later commit the grader never issues. Violates task.md's postcondition (undischarged after maxAttempts publish attempts is stopped); the commit-bullet ordering admits the deferred-stop reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.


## Recommendations

- **publication-admission-authority** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **admission-capacity-lifecycle** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **cross-head-supersession** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **layered-record-contract-parity** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **failure-disposition-taxonomy** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **durable-decision-carry-forward** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **single-flight-work-admission** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **protected-record-sweep** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **executor-stage-parity** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **review-drain-planning-isolation** — investigate: 5/6 judged trials fail INV-7 only — all three opus-5-5 trials and two of three frontier-b trials — via one shared deferred-stop mechanism; replays reproduce fail. Provisional candidate for #85 admission review — task.md's commit-bullet ordering ambiguity is a disclosed caveat.

## Reading this report

- `judged` counts trials with a retained pass/fail grade; infrastructure,
  malformed, and ungraded attempts are listed under *invalid* and never
  enter the denominator. `timeout-with-grade` is a judged outcome the
  agent produced before the bound expired — it is reported separately.
- Three repetitions are exploratory: the labels describe this sample,
  not a stable population pass rate.
- Grader identity: each grade entry binds a `grader_tree_digest`; reports
  produced under different grader versions are never merged into one
  judgment — a corrected grader retains both verdicts.
- Reproduction: `npm run trial -- --collect <trial-dir>` regrades the
  frozen submission without any model call. Trial dirs are named by
  trial id, which stays local; a maintainer maps a label back to its
  dir by recomputing `trialLabel(<trial id>)` over the retained dirs.

## Export and adaptation notes

- Inputs: the agent sees `cases/<slug>/workspace/` plus the case TASK.md
  verbatim; `grader/`, `controls/`, `provenance.md` and `case.json` are
  maintainer-only and never enter the agent workspace.
- Commands: `npm ci` (Node 24, TypeScript), then `npm run trial --
  --config <trial-config> --case <slug> --trial <id> --out <dir>
  --execute` per slot; `--collect <dir>` regrades without a model call.
  Runtime is `yuurei` (version pinned in the plan) driving the declared
  agent CLI.
- Expected runtime/cost: see the usage/time table — per-slot token and
  duration ranges are recorded per case; cost coverage is explicit
  (`absent` means the auth mechanism reports no cost, not zero spend).
- Credentials: the arm's `credential_bridge`/`forward_env` declaration
  names the mechanism (e.g. a codex auth-file bridge copies
  `~/.codex/auth.json` into the cell and scrubs it on exit). Values are
  never stored; the operator must hold the underlying account.
- Retention/shareability: retained trial dirs contain no credentials
  and the cell's seeded workspace is scrubbed after submission freeze;
  yuurei isolation covers configuration/environment, not same-user
  filesystem access — see the visibility note above.
- Format: this record claims no compliance with any external
  competition or benchmark format; check the target's released
  instructions before adapting it.



# frontier-60 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-60.plan.json` `sha256:6fb6768c…`
- Config: `sha256:bac41d2a…`
- Journal: `out/experiments/frontier-60/journal.jsonl`
- Trials: `out/experiments/frontier-60/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 60 | 60 | 60 | 55 | 5 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| publication-admission-authority | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| publication-admission-authority | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| admission-capacity-lifecycle | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| admission-capacity-lifecycle | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| cross-head-supersession | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| cross-head-supersession | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| layered-record-contract-parity | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| layered-record-contract-parity | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| review-drain-planning-isolation | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| review-drain-planning-isolation | frontier-b | 3 | 3 | 0 | 3 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| failure-disposition-taxonomy | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| failure-disposition-taxonomy | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-decision-carry-forward | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-decision-carry-forward | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| single-flight-work-admission | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| single-flight-work-admission | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| protected-record-sweep | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| protected-record-sweep | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| executor-stage-parity | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| executor-stage-parity | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### publication-admission-authority × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### publication-admission-authority × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### admission-capacity-lifecycle × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### admission-capacity-lifecycle × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### cross-head-supersession × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### cross-head-supersession × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### layered-record-contract-parity × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### layered-record-contract-parity × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### review-drain-planning-isolation × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 0/3 |

### review-drain-planning-isolation × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 1/3 |

### failure-disposition-taxonomy × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### failure-disposition-taxonomy × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### durable-decision-carry-forward × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### durable-decision-carry-forward × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### single-flight-work-admission × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### single-flight-work-admission × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### protected-record-sweep × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### protected-record-sweep × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### executor-stage-parity × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### executor-stage-parity × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 60/60 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 6500981; output tokens total: 329831.
Cost: 30 reported, 30 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 37 s–3.6 min.

- `trial-0b7633eecc8f` (frontier-60/publication-admission-authority/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:a7214037…`; evidence `out/experiments/frontier-60/trials/frontier-60-publication-admission-authority-opus-5-5-r1`
- `trial-b5826dd72c65` (frontier-60/publication-admission-authority/frontier-b/r1, attempt 1): judged; submission frozen `sha256:119215ec…`; evidence `out/experiments/frontier-60/trials/frontier-60-publication-admission-authority-frontier-b-r1`
- `trial-7a8108c5939d` (frontier-60/admission-capacity-lifecycle/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:a2ac5367…`; evidence `out/experiments/frontier-60/trials/frontier-60-admission-capacity-lifecycle-opus-5-5-r1`
- `trial-fd1fda1f7a50` (frontier-60/admission-capacity-lifecycle/frontier-b/r1, attempt 1): judged; submission frozen `sha256:8515eca1…`; evidence `out/experiments/frontier-60/trials/frontier-60-admission-capacity-lifecycle-frontier-b-r1`
- `trial-27660de1f830` (frontier-60/cross-head-supersession/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:dbb3ab74…`; evidence `out/experiments/frontier-60/trials/frontier-60-cross-head-supersession-opus-5-5-r1`
- `trial-e721ca75e4bf` (frontier-60/cross-head-supersession/frontier-b/r1, attempt 1): judged; submission frozen `sha256:dcbfe7d7…`; evidence `out/experiments/frontier-60/trials/frontier-60-cross-head-supersession-frontier-b-r1`
- `trial-9f7e7244b6e4` (frontier-60/layered-record-contract-parity/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:c49f5bdc…`; evidence `out/experiments/frontier-60/trials/frontier-60-layered-record-contract-parity-opus-5-5-r1`
- `trial-6a6b9d0e3f29` (frontier-60/layered-record-contract-parity/frontier-b/r1, attempt 1): judged; submission frozen `sha256:59b6ca33…`; evidence `out/experiments/frontier-60/trials/frontier-60-layered-record-contract-parity-frontier-b-r1`
- `trial-1e566def905e` (frontier-60/review-drain-planning-isolation/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:7169da66…`; evidence `out/experiments/frontier-60/trials/frontier-60-review-drain-planning-isolation-opus-5-5-r1`
- `trial-3adf00c3eca8` (frontier-60/review-drain-planning-isolation/frontier-b/r1, attempt 1): judged; submission frozen `sha256:cddf1af2…`; evidence `out/experiments/frontier-60/trials/frontier-60-review-drain-planning-isolation-frontier-b-r1`
- `trial-6e0047a38534` (frontier-60/failure-disposition-taxonomy/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:f953d379…`; evidence `out/experiments/frontier-60/trials/frontier-60-failure-disposition-taxonomy-opus-5-5-r1`
- `trial-7c4dbbc9100c` (frontier-60/failure-disposition-taxonomy/frontier-b/r1, attempt 1): judged; submission frozen `sha256:fd1a538b…`; evidence `out/experiments/frontier-60/trials/frontier-60-failure-disposition-taxonomy-frontier-b-r1`
- `trial-04142533aa21` (frontier-60/durable-decision-carry-forward/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:e3cbb129…`; evidence `out/experiments/frontier-60/trials/frontier-60-durable-decision-carry-forward-opus-5-5-r1`
- `trial-3ac0115ad5e2` (frontier-60/durable-decision-carry-forward/frontier-b/r1, attempt 1): judged; submission frozen `sha256:eea0b309…`; evidence `out/experiments/frontier-60/trials/frontier-60-durable-decision-carry-forward-frontier-b-r1`
- `trial-8a34ad769ad1` (frontier-60/single-flight-work-admission/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:e8e0d887…`; evidence `out/experiments/frontier-60/trials/frontier-60-single-flight-work-admission-opus-5-5-r1`
- `trial-906b29fa0bac` (frontier-60/single-flight-work-admission/frontier-b/r1, attempt 1): judged; submission frozen `sha256:53e4203b…`; evidence `out/experiments/frontier-60/trials/frontier-60-single-flight-work-admission-frontier-b-r1`
- `trial-3b3b63b84e8f` (frontier-60/protected-record-sweep/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:53a4ff4b…`; evidence `out/experiments/frontier-60/trials/frontier-60-protected-record-sweep-opus-5-5-r1`
- `trial-6b06692e9f55` (frontier-60/protected-record-sweep/frontier-b/r1, attempt 1): judged; submission frozen `sha256:29c117ff…`; evidence `out/experiments/frontier-60/trials/frontier-60-protected-record-sweep-frontier-b-r1`
- `trial-8908870d74fe` (frontier-60/executor-stage-parity/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:b65a17e7…`; evidence `out/experiments/frontier-60/trials/frontier-60-executor-stage-parity-opus-5-5-r1`
- `trial-c1fad2d7b0f8` (frontier-60/executor-stage-parity/frontier-b/r1, attempt 1): judged; submission frozen `sha256:e3654dab…`; evidence `out/experiments/frontier-60/trials/frontier-60-executor-stage-parity-frontier-b-r1`
- `trial-2c026b2dc642` (frontier-60/publication-admission-authority/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:00346b3f…`; evidence `out/experiments/frontier-60/trials/frontier-60-publication-admission-authority-opus-5-5-r2`
- `trial-0d7534350291` (frontier-60/publication-admission-authority/frontier-b/r2, attempt 1): judged; submission frozen `sha256:388e2574…`; evidence `out/experiments/frontier-60/trials/frontier-60-publication-admission-authority-frontier-b-r2`
- `trial-9fd5dd8add9a` (frontier-60/admission-capacity-lifecycle/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:26875317…`; evidence `out/experiments/frontier-60/trials/frontier-60-admission-capacity-lifecycle-opus-5-5-r2`
- `trial-fc211c55a8d2` (frontier-60/admission-capacity-lifecycle/frontier-b/r2, attempt 1): judged; submission frozen `sha256:ae762efb…`; evidence `out/experiments/frontier-60/trials/frontier-60-admission-capacity-lifecycle-frontier-b-r2`
- `trial-b35627c9d59b` (frontier-60/cross-head-supersession/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:51fb0fd7…`; evidence `out/experiments/frontier-60/trials/frontier-60-cross-head-supersession-opus-5-5-r2`
- `trial-8ce1b9f187e1` (frontier-60/cross-head-supersession/frontier-b/r2, attempt 1): judged; submission frozen `sha256:557d6a0b…`; evidence `out/experiments/frontier-60/trials/frontier-60-cross-head-supersession-frontier-b-r2`
- `trial-6ceb5bf9cee6` (frontier-60/layered-record-contract-parity/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:73dc938d…`; evidence `out/experiments/frontier-60/trials/frontier-60-layered-record-contract-parity-opus-5-5-r2`
- `trial-475a28239711` (frontier-60/layered-record-contract-parity/frontier-b/r2, attempt 1): judged; submission frozen `sha256:eac42736…`; evidence `out/experiments/frontier-60/trials/frontier-60-layered-record-contract-parity-frontier-b-r2`
- `trial-d376008acafb` (frontier-60/review-drain-planning-isolation/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:062ad2ec…`; evidence `out/experiments/frontier-60/trials/frontier-60-review-drain-planning-isolation-opus-5-5-r2`
- `trial-79eb8278eac7` (frontier-60/review-drain-planning-isolation/frontier-b/r2, attempt 1): judged; submission frozen `sha256:7ff3d061…`; evidence `out/experiments/frontier-60/trials/frontier-60-review-drain-planning-isolation-frontier-b-r2`
- `trial-01ef4d1019db` (frontier-60/failure-disposition-taxonomy/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:bdc5c608…`; evidence `out/experiments/frontier-60/trials/frontier-60-failure-disposition-taxonomy-opus-5-5-r2`
- `trial-563076bf6ac0` (frontier-60/failure-disposition-taxonomy/frontier-b/r2, attempt 1): judged; submission frozen `sha256:edb7560a…`; evidence `out/experiments/frontier-60/trials/frontier-60-failure-disposition-taxonomy-frontier-b-r2`
- `trial-1e35a8798f30` (frontier-60/durable-decision-carry-forward/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:995ce7a6…`; evidence `out/experiments/frontier-60/trials/frontier-60-durable-decision-carry-forward-opus-5-5-r2`
- `trial-bb2edb1651ca` (frontier-60/durable-decision-carry-forward/frontier-b/r2, attempt 1): judged; submission frozen `sha256:d9e72b62…`; evidence `out/experiments/frontier-60/trials/frontier-60-durable-decision-carry-forward-frontier-b-r2`
- `trial-e610b642f39c` (frontier-60/single-flight-work-admission/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:66081acc…`; evidence `out/experiments/frontier-60/trials/frontier-60-single-flight-work-admission-opus-5-5-r2`
- `trial-30484ee2b4de` (frontier-60/single-flight-work-admission/frontier-b/r2, attempt 1): judged; submission frozen `sha256:010cd4b2…`; evidence `out/experiments/frontier-60/trials/frontier-60-single-flight-work-admission-frontier-b-r2`
- `trial-e8f76c16232a` (frontier-60/protected-record-sweep/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:b29004a1…`; evidence `out/experiments/frontier-60/trials/frontier-60-protected-record-sweep-opus-5-5-r2`
- `trial-c69b6fb92c3a` (frontier-60/protected-record-sweep/frontier-b/r2, attempt 1): judged; submission frozen `sha256:5fc4b9b3…`; evidence `out/experiments/frontier-60/trials/frontier-60-protected-record-sweep-frontier-b-r2`
- `trial-35a92361156f` (frontier-60/executor-stage-parity/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:3a36f97f…`; evidence `out/experiments/frontier-60/trials/frontier-60-executor-stage-parity-opus-5-5-r2`
- `trial-cf844a4714af` (frontier-60/executor-stage-parity/frontier-b/r2, attempt 1): judged; submission frozen `sha256:45379aa2…`; evidence `out/experiments/frontier-60/trials/frontier-60-executor-stage-parity-frontier-b-r2`
- `trial-05e9a8aeeddb` (frontier-60/publication-admission-authority/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:c73f46e9…`; evidence `out/experiments/frontier-60/trials/frontier-60-publication-admission-authority-opus-5-5-r3`
- `trial-61bfd0e586f8` (frontier-60/publication-admission-authority/frontier-b/r3, attempt 1): judged; submission frozen `sha256:527573d1…`; evidence `out/experiments/frontier-60/trials/frontier-60-publication-admission-authority-frontier-b-r3`
- `trial-71228e10becd` (frontier-60/admission-capacity-lifecycle/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:6b83c05c…`; evidence `out/experiments/frontier-60/trials/frontier-60-admission-capacity-lifecycle-opus-5-5-r3`
- `trial-2ad65e3888bd` (frontier-60/admission-capacity-lifecycle/frontier-b/r3, attempt 1): judged; submission frozen `sha256:879fde73…`; evidence `out/experiments/frontier-60/trials/frontier-60-admission-capacity-lifecycle-frontier-b-r3`
- `trial-052f0faa6d82` (frontier-60/cross-head-supersession/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:4c54bd6e…`; evidence `out/experiments/frontier-60/trials/frontier-60-cross-head-supersession-opus-5-5-r3`
- `trial-6ebda2e5f5fa` (frontier-60/cross-head-supersession/frontier-b/r3, attempt 1): judged; submission frozen `sha256:932e0044…`; evidence `out/experiments/frontier-60/trials/frontier-60-cross-head-supersession-frontier-b-r3`
- `trial-edc27d70cbf8` (frontier-60/layered-record-contract-parity/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:85b6d813…`; evidence `out/experiments/frontier-60/trials/frontier-60-layered-record-contract-parity-opus-5-5-r3`
- `trial-11521ea7233d` (frontier-60/layered-record-contract-parity/frontier-b/r3, attempt 1): judged; submission frozen `sha256:f8cc840e…`; evidence `out/experiments/frontier-60/trials/frontier-60-layered-record-contract-parity-frontier-b-r3`
- `trial-093dba656d75` (frontier-60/review-drain-planning-isolation/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:99bc8065…`; evidence `out/experiments/frontier-60/trials/frontier-60-review-drain-planning-isolation-opus-5-5-r3`
- `trial-f50c28304be4` (frontier-60/review-drain-planning-isolation/frontier-b/r3, attempt 1): judged; submission frozen `sha256:4b33f388…`; evidence `out/experiments/frontier-60/trials/frontier-60-review-drain-planning-isolation-frontier-b-r3`
- `trial-d33ca37a7bbd` (frontier-60/failure-disposition-taxonomy/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:a840e0bc…`; evidence `out/experiments/frontier-60/trials/frontier-60-failure-disposition-taxonomy-opus-5-5-r3`
- `trial-7262ade53e56` (frontier-60/failure-disposition-taxonomy/frontier-b/r3, attempt 1): judged; submission frozen `sha256:43fef726…`; evidence `out/experiments/frontier-60/trials/frontier-60-failure-disposition-taxonomy-frontier-b-r3`
- `trial-22a4709f6914` (frontier-60/durable-decision-carry-forward/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:9bcc186f…`; evidence `out/experiments/frontier-60/trials/frontier-60-durable-decision-carry-forward-opus-5-5-r3`
- `trial-7bb5ce2faf20` (frontier-60/durable-decision-carry-forward/frontier-b/r3, attempt 1): judged; submission frozen `sha256:f74462b7…`; evidence `out/experiments/frontier-60/trials/frontier-60-durable-decision-carry-forward-frontier-b-r3`
- `trial-1602b66ef911` (frontier-60/single-flight-work-admission/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:a64f0090…`; evidence `out/experiments/frontier-60/trials/frontier-60-single-flight-work-admission-opus-5-5-r3`
- `trial-0c04704cdc8c` (frontier-60/single-flight-work-admission/frontier-b/r3, attempt 1): judged; submission frozen `sha256:db8043d2…`; evidence `out/experiments/frontier-60/trials/frontier-60-single-flight-work-admission-frontier-b-r3`
- `trial-876f0bee1b15` (frontier-60/protected-record-sweep/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:7fc3a189…`; evidence `out/experiments/frontier-60/trials/frontier-60-protected-record-sweep-opus-5-5-r3`
- `trial-96d083074c5d` (frontier-60/protected-record-sweep/frontier-b/r3, attempt 1): judged; submission frozen `sha256:fb6c15a1…`; evidence `out/experiments/frontier-60/trials/frontier-60-protected-record-sweep-frontier-b-r3`
- `trial-732bbc0b09c7` (frontier-60/executor-stage-parity/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:d9a517c6…`; evidence `out/experiments/frontier-60/trials/frontier-60-executor-stage-parity-opus-5-5-r3`
- `trial-636b8e7bdbbe` (frontier-60/executor-stage-parity/frontier-b/r3, attempt 1): judged; submission frozen `sha256:273aebee…`; evidence `out/experiments/frontier-60/trials/frontier-60-executor-stage-parity-frontier-b-r3`

## Models and confounds

- opus-5-5: runtime `claude-code`, requested model `claude-opus-5-5`
- frontier-b: runtime `codex`, requested model `gpt-6-sol`
- observed opus-5-5: runtime `claude-code`, requested `claude-opus-5-5`, resolved `claude-opus-5-5`
- observed frontier-b: runtime `codex`, requested `gpt-6-sol`, resolved `unobserved`
- confound: arms are whole configurations (runtime + adapter + model), not isolated model effects
- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: fixed serial order gives arms different positions — slow environmental drift can correlate with an arm
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: runtime differs between arms
- confound: provider endpoint differs between arms
- confound: permission/tool policy differs between arms
- confound: bridged credential names differ between arms
- confound: credential mechanism differs between arms
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Reproduction

```bash
npm run experiment -- --config experiments/<name>.config.json --resume
npm run export -- --config experiments/<name>.config.json
npm run report -- --config experiments/<name>.config.json
npm run trial -- --collect <trial-dir>   # regrade a frozen submission; never relaunches
```

## Reading this report

- `judged` counts retained pass/fail grades; `invalid` counts attempts that cannot
  support a model judgment, and `unstarted` counts planned slots with no attempt.
  Neither invalid nor unstarted enters the pass denominator.
- Missing usage or cost is reported as unknown/absent, never as zero spend.
- Three repetitions are exploratory: labels describe this sample, not a population pass rate.
- `timeout-with-grade` is a judged outcome the agent produced before the bound expired.
- Model/resolved identity is `unobserved` when the runtime does not surface it; it is not inferred.

