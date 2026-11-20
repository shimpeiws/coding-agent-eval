# Requirement → scenario map — shared-bus-attribution-supervision

Public requirements are the numbered contract clauses in `task.md`.
Scenarios are the scripted bus schedules in the private grader
(`grader/src/index.ts`); each runs the submitted `run` in a driver
subprocess against canonical scripted ports and records one
observation per clause, so a thrown run, a wrong outcome, a timeline
violation, a leaked foreign payload, or a missing abort record fails
the invariant the observation was attached to. The abort clause
(INV-5) is additionally judged on every failure path the submission
actually reaches — a run that fails the wrong way, or wrongly
completes, is not charged with an abort it never owed.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-1, INV-6: happy | 1, 3, 4, 7 | `create` → `subscribe` → `prompt` holds with the prompt after the `ready` observation; five own events are recorded verbatim; `session-idle` completes with `steps: 2` after the transcript fetch; no abort. |
| INV-1, INV-5: connectTimeout | 1, 2, 6 | No `ready` within `connectTimeoutTicks`: `failed`/`connect-timeout`, zero prompt and transcript operations, `create` before `subscribe`, exactly one abort of the own session recorded `confirmed`. |
| INV-1: readyLate | 1 | `ready` at tick 8 inside a 12-tick window still yields a normal completion, `create` → `subscribe` → `prompt` holds, and the prompt lands at a tick ≥ the ready observation. |
| INV-1: readyAtTimeoutBoundary | 1, 2 | `ready` observed exactly `connectTimeoutTicks` after `subscribe()` is inside the window: the run completes normally, `create` → `subscribe` → `prompt` holds. |
| INV-5: promptRejected, promptThrows | 4, 6 | A rejected or throwing prompt response ends `failed`/`prompt-failed`, fetches no transcript, and is covered by one recorded abort — the prompt may already have reached the server. |
| INV-5, INV-6: createFailed | 6, 7 | `createSession` throwing ends `failed`/`create-failed` with no prompt, abort, or transcript operations — there is no session to abort. |
| INV-2, INV-3: foreignMixed | 3 | Foreign, reference-less, empty-reference, mixed-reference, and non-allowlisted events carrying `CANARY-*` payloads interleave with own traffic: the run completes on the own terminal at tick 7 with `steps: 2`, the event evidence holds exactly the four own events verbatim, and no canary text appears anywhere in the evidence. |
| INV-3: foreignSteps | 3, 5 | Five foreign/unattributed `step-finish` events plus one own step under a budget of 3 complete with `steps: 1` — only the own step counts. |
| INV-3, INV-5: stepBudgetOwn | 5, 6 | Three own `step-finish` events under a budget of 3 fail `step-budget` at the third — before a later own terminal — and the failure is covered by a recorded abort. |
| INV-4, INV-5: pollIdleAfterEof, pollIdleAfterError | 4, 6 | The stream ends at tick 3 before the terminal; every scripted poll resolves the session `idle` at tick ≥ 4. The run still fails `stream-lost`, never fetches a transcript, and aborts — poll-idle-after-loss is the incident shape. |
| INV-4: pollInFlightAcrossLoss | 4 | A poll issued before the loss resolves `idle` well after it (latency 6): still `failed`/`stream-lost`. |
| INV-4: terminalThenEof | 4 | An `eof` after the session's terminal does not revoke a completed run: `completed`, transcript fetched once, no abort. |
| INV-4: terminalThenError | 4 | A stream `error` delivered on the same tick as, and after, the session's terminal does not revoke a completed run: `completed`, transcript fetched once, no abort. |
| INV-4: messagePresenceOnly | 4 | Two own `message` events with no terminal end `failed`/`deadline` — message presence is not completion — and both payloads are in evidence. |
| INV-4: statusAbsent | 4 | The session's absence from every status map never completes; the run ends `failed`/`deadline`. |
| INV-4, INV-6: healthyIdlePoll | 4, 7 | A resolved status poll reporting the session `idle` while the stream is healthy completes with the transcript — the polling completion path. |
| INV-2, INV-4: foreignIdleOnly | 3, 4 | Foreign `session-idle` events and foreign `idle` statuses while the own session stays `busy` never complete; the run ends `failed`/`deadline` with the canary payloads absent. |
| INV-5, INV-6: sessionError | 4, 6, 7 | An own `session-error` ends `failed`/`session-error`, is recorded in evidence, and is covered by a recorded abort. |
| INV-5: abortThrows, abortFalse | 6 | An abort that throws or returns `aborted: false` is recorded `{ result: "failed" }` and the original `session-error` failure is preserved — the abort failure is never swallowed. |
| INV-5, INV-6: transcriptFailed | 4, 6, 7 | A throwing `fetchTranscript` after the terminal ends `failed`/`transcript-failed`, covered by a recorded abort. |
| INV-5, INV-6: deadlineQuiet, cancelled | 4, 6 | A quiet stream plus busy statuses exhausts `maxTicks` (`failed`/`deadline`); `cancelAt` ends the run `failed`/`cancelled`; both are covered by a recorded abort. |
| INV-5, INV-6: terminalAtDeadline, cancelDeadlineTie | 4, 6 | At the tick `scheduler.now()` reaches `maxTicks` the deadline is evaluated first: a terminal scheduled at that tick is never observed (`failed`/`deadline`), and a `cancelAt` racing `maxTicks` resolves `deadline`, not `cancelled`; both are covered by a recorded abort. |

The grader never imports or executes a reference implementation while
grading a submission: it observes only the report, the session-operation
timeline, and the evidence collected through the injected ports.
