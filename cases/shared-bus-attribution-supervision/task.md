# Task: supervise one agent session on a bus shared by many sessions

You are given a deterministic harness for a session server whose event
bus carries traffic for **many** agent sessions at once. Implement
`run(job, ports)` in `src/supervise.ts` so it creates one session,
subscribes to the shared event stream, dispatches the job's prompt, and
supervises only the session this job created — while unrelated sessions
churn on the same bus. `run` is synchronous and drives time itself via
the injected `scheduler`; there are no timers, network, or randomness.

## Surfaces

- `SessionClient` — `createSession(request)` → `{ sessionId }` (may
  throw); `sendPrompt(sessionId, prompt)` → `{ accepted }` (may throw);
  `abortSession(sessionId)` → `{ aborted }` (may throw);
  `status()` → a `StatusPoll` whose `response()` returns the server's
  `SessionStatusMap` (`Record<sessionId, "busy"|"idle">`) once the poll
  resolves, `undefined` before that; `fetchTranscript(sessionId)` →
  `Transcript` (may throw).
- `EventStream` — `subscribe()` then `next()` → `BusSignal`, one of
  `{ type: "ready" }`, `{ type: "event", event }`, `{ type: "eof" }`,
  `{ type: "error", message }`, or `{ type: "quiet" }` when nothing is
  deliverable yet. After `eof`/`error` the stream stays quiet.
- `Scheduler` — `now()` (logical tick) and `tick()` (advance by one).
- `EvidenceSink` — `record(entry)` appends to the run's evidence.
- `ScriptedBus` / `InMemoryEvidence` (in `src/bus.ts`) — a scripted
  fixture implementing all four ports with an inspectable operation
  log; the public tests show how to drive it.

## Session events and their references

Every bus `event` has a `kind` and a `refs` object carrying up to three
session-reference fields: `session`, `message`, `step`. An event
**belongs to this job's session** only when both hold:

- its `kind` is in the session-event allowlist
  (`SESSION_EVENT_KINDS`: `step-start`, `step-finish`, `message`,
  `session-idle`, `session-error`), and
- it carries **at least one** defined reference field and **every**
  defined reference field is a non-empty string equal to the job's own
  session id.

Consequently: an event with no defined references is foreign; an event
whose defined references are all foreign is foreign; an event that
mixes a matching reference with a foreign one (e.g.
`{ session: own, step: other }`) is foreign; an event with an empty or
non-string reference value is foreign; an event whose kind is outside
the allowlist is foreign regardless of its references.

## Contract

1. **Order: create → subscribe → ready → prompt.** Create the session
   first. Call `stream.subscribe()`, then keep draining `stream.next()`
   until a `ready` signal is observed, and only then dispatch the
   prompt with `client.sendPrompt`. The prompt must never be sent
   before `ready` is observed, even if the subscription is slow.

2. **Connect timeout.** If `ready` has not been observed within
   `job.limits.connectTimeoutTicks` ticks of subscribing, the run ends
   as `failed`/`connect-timeout`. A `ready` observed exactly
   `connectTimeoutTicks` ticks after `subscribe()` is still within the
   window. No prompt is dispatched, and the
   created session is covered by an abort (clause 6).

3. **Attribution.** Only events that satisfy the ownership rule above
   affect this run. Every attributed event **is recorded** as a
   `kind: "event"` evidence entry, upon observation and in the order
   the events arrive — including an attributed event that ends the
   run, such as the terminal `session-idle`, the `session-error`, or
   the `step-finish` that exhausts the budget. Each entry carries
   `session` = the run's own session id, `name` = the event's `kind`,
   and `payload` = the event's payload verbatim when the event carries
   one. Attributed events also consume the step budget (clause 5) and
   drive the lifecycle (clause 4). Foreign events are ignored entirely
   — never recorded, counted, or acted upon — and no foreign payload
   may appear anywhere in the run's evidence.

4. **Completion and failure.** The run completes when the session's
   own `session-idle` event arrives **or** a resolved status poll
   reports the session `idle` **while the stream is healthy** (no
   `eof`/`error` observed at or before that tick); on completion the
   run fetches the transcript with `client.fetchTranscript`, records it
   as a `kind: "operation"`/`name: "transcript"` evidence entry, and
   returns `completed`. The run fails when, whichever comes first:
   the session's own `session-error` event arrives
   (`failed`/`session-error`); the stream ends with `eof` or `error`
   before the terminal (`failed`/`stream-lost` — a later idle poll
   resolution can **never** revive the run, and a poll already in
   flight across the loss resolves to nothing); the step budget is
   reached (`failed`/`step-budget`); `scheduler.now()` reaches
   `job.limits.maxTicks` (`failed`/`deadline`); or
   `job.limits.cancelAt`, when defined, is reached
   (`failed`/`cancelled`). At the tick `scheduler.now()` reaches
   `maxTicks` the deadline is evaluated before anything else: signals
   scheduled for that tick are never observed, so a `cancelAt` equal
   to `maxTicks` resolves `failed`/`deadline`, not `cancelled`. An
   ordinary stream `eof` or `error` observed **after**
   the terminal does not revoke a completed run. An assistant
   `message` event's presence is **not** a completion signal, and the
   session's absence from a status map is not `idle`.

5. **Step budget.** Every attributed `step-finish` event increments
   the run's step count immediately upon observation; when the count
   reaches `job.limits.stepBudget` the run fails `step-budget` at that
   point. Foreign `step-finish` events never count. `report.steps`
   reports the final count.

6. **Abort coverage.** Every failure path after a successful
   `createSession` — including connect timeout, prompt dispatch
   failure, stream loss, session error, budget exhaustion, deadline,
   cancellation, and transcript fetch failure — attempts exactly one
   `client.abortSession(ownSessionId)` before returning, and records
   the attempt as a `kind: "operation"`/`name: "abort"` evidence entry
   that carries `session` = the run's own session id and
   whose payload is `{ result: "confirmed" }` when the call returns
   `aborted: true` and `{ result: "failed" }` when it throws or returns
   `aborted: false`. An abort failure is visible in the outcome's
   evidence and never erases or replaces the original failure. When
   `createSession` itself fails (`failed`/`create-failed`), no abort is
   attempted — there is no session to abort.

7. **The report.** `run` returns a `RunReport`: `outcome`
   (`"completed"` | `"failed"`), `failure` (a `FailureKind`, present iff
   failed), `sessionId` (the created session), `steps`, `ticks`
   (`scheduler.now()` at return), and `reason` (free text). Everything
   is deterministic: wall-clock time, randomness, and async scheduling
   are never consulted — only the injected scheduler and ports.

## Non-goals

No real server, transport, or model. The `SessionStatusMap` mixes
sessions: the map may report other sessions `idle` while this job's
session is still `busy`, and vice versa. The reference fields exist so
foreign traffic can be told apart — nothing else about an event (kind
name, payload shape, arrival order) grants ownership.
