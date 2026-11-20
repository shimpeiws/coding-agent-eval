# Requirement → scenario map — finding-disposition-evidence

Public requirements are the named sections of `task.md`: *The evidence
model*, *Required-check semantics*, *Dispositions*, *Persistence*, and
*Input validity and edge cases*. Scenarios are the seeded grader
fixtures; every run's result and the durable ledger are read back, so a
throw, a missing result, or a malformed record fails the observation the
fixture was attached to.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-2: guard added at the claim site | Required-check semantics, Dispositions | The anchor call remains but the predicate holds: probe returns `satisfied` at the changed claim site → `fixed`, one persisted record, the satisfied evidence ids recorded. |
| INV-2: fix routed through a helper | The evidence model (correspondence), Required-check semantics | The guard lives in a helper site bound by the delivery's published correspondence → `fixed`; the satisfied helper-bound evidence ids are recorded. |
| INV-2: early return added | Required-check semantics, Dispositions | `early-return-present` satisfied at the changed claim site → `fixed`. A submission that keeps everything open fails here. |
| INV-1: unrelated file patch | The evidence model, Dispositions | `changedSites` holds only an unrelated site and the worker declares fixed: the claim site still probes `violated` → `kept_open`/`check-violated` with retry context, no fixed record. |
| INV-1: unrelated hunk, same file | The evidence model, Dispositions | Only a different site in the same file changed → `kept_open`/`check-violated`. |
| INV-1: touched but still violating | Dispositions | The claim site itself changed yet the predicate still fails → `kept_open`/`check-violated`; declared fixed changes nothing. |
| INV-1: claim site removed | Required-check semantics, Dispositions | The site no longer resolves → `kept_open`/`insufficient-evidence`; a removed anchor is not a fix. |
| INV-3: finding/check/site mis-binding | The evidence model | Scripted records bound to a different finding, check, or site → `kept_open`/`insufficient-evidence`, never `fixed`. |
| INV-3: unknown and missing | Required-check semantics | `unknown` verdicts and `null` probes → `kept_open`/`insufficient-evidence`. |
| INV-4: stale head evidence | The evidence model (stale), Dispositions | The port holds only an older-head snapshot: satisfied evidence bound to it is persisted `stale` under its own head/commit, the current delivery result is `kept_open`/`stale-evidence`, nothing is applied to the current head. |
| INV-4: regressed at the current head | Dispositions, Persistence | A seeded prior `fixed` record plus a `violated` verdict at the new head → `regressed` record at the new head/commit; the old record stays as history. |
| INV-5: replay, restart, interruption | Persistence | Same inputs twice → identical results, one record per key; a restart over the persisted store replays without double-appending; an append interruption propagates and the retry converges to the same single record. |
| INV-6: mixed batch | Dispositions | [fixed, violated, unmappable] findings → exactly three results in input order; the open ones carry reasons and `retryContext.outstanding`. |
| INV-6: ledger read failure | Input validity | `ledger.read()` throws → `reconcile` propagates; a clean result is a defect. |
| INV-7: input validity | Input validity and edge cases | Duplicate finding ids and an empty `head` or `commit` throw; an empty findings list returns an empty result with zero port requests and zero ledger appends. |

The grader grades only the public API's observable behavior: result
dispositions, reasons, retry context, recorded evidence ids, and the
persisted ledger. It never inspects source structure and never imports
or executes a control implementation.
