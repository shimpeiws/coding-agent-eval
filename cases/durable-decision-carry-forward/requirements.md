# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the public API.
The grader's `check` wrapper records exceptions as failed contract
observations; no observation is inferred from a reference implementation
or model result.

| Requirement | Invariant | Every assertion / scenario |
| --- | --- | --- |
| suppression carry-forward | INV-1 | Undecided [f1,f2] halt once; after `dismiss(f1)`/`accept(f2)` recorded under the first halt episode, run-2 and run-3 must both settle with a `suppressed` event per finding id and no further halt. |
| fix is a repair directive | INV-2 | Recorded `fix` survives an intervening empty generation and is dispatched exactly once when the finding reappears (events contain `dispatched` and `settled`, no wait carries the finding); a decided `fix` reaches the repair port exactly once and never emits `suppressed`. |
| discharge binding + retry context | INV-3 | `fix` + scripted `timed_out` then `completed`: run outcome `armed` with `dispatched`/`armed` events; durable state `{attempts:1,lastOutcome:"timed_out",discharged:false}`; no wait carries the finding; the next run dispatches with context `{attempts:1,lastOutcome:"timed_out"}` (first call carried none) and discharges only after the completed outcome. |
| wait payload | INV-4 | With `f1` undecided, `f2` dismissed and `m1` meta, the single recorded wait equals episode `halt-run-1`, the subject, and exactly `[f1]`; with every finding decided, two runs record zero waits (no unanswerable/empty waits). |
| meta findings | INV-5 | `[m1,m2]` with no decisions → outcome `settled`, events `ignored-meta` per finding and `auto-settled`, zero waits, zero repair calls; a meta finding mixed into an otherwise unanswered round stays out of the wait payload. |
| settled stays settled | INV-6 | `fix`(completed)+`dismiss`+meta → events `dispatched`,`settled`,`suppressed`,`ignored-meta`,`auto-settled`, outcome `settled`, zero waits; a second run repeats the settlement; a discharged-and-closed finding is never re-dispatched when the store is reused by a fresh harness. |

The `wait.findings` payload, `dispatched`/`settled`/`armed`/`suppressed`
event kinds, the recorded repair-call contexts and the durable store
fields (`attempts`, `lastOutcome`, `discharged`) are asserted literally.
A wait whose finding list contains decided or meta findings fails the
payload check. No real-time waits exist; generation count is the logical
clock. The store used by the grader is the harness's own durable
implementation, so decision state provably outlives every run boundary.
