# terminal-card-live-run-reconciliation — task

A task runner keeps three durable stores:

- a **card ledger** (`CardLedger`) with cards that are `active` or
  `archived`;
- a **run ledger** (`RunLedger`) holding run records in status
  `running`, `pending_retry`, or `settled`. Runs in `running` or
  `pending_retry` count as live and occupy capacity —
  `runs.admit(...)` refuses with `CapacityFullError` while the number
  of live runs reaches `maxConcurrentLive`;
- a **resume-event log** (`ResumeEventLog`) holding events that are
  `waiting`, `resolved`, or `expired`. An event with `origin: "unbound"`
  names ship task ids but has no confirmed binding yet.

The defect this exercises: a card was archived by an operator, but its
run record stayed `pending_retry` forever. The stale record still
occupied a live slot, its pending budget long expired without anything
settling it, and an unbound resume event naming the same task stayed
`waiting` even though the run could never come back.

Implement `createSweeper(deps)` in `src/sweep.ts`. `sweep(now)` takes a
logical tick (seconds; all record timestamps use the same clock) and
returns a `SweepReport` of what it changed.

## Required sweep behavior

1. **Settle orphaned pending retries.** For each run with
   `status === "pending_retry"`:
   - if its card (`run.taskId`) exists and is `archived`, set
     `status: "settled"`, `settleReason: "card-terminal"`,
     `settledAt: now`;
   - else if `now - run.pendingSince > run.pendingBudgetSeconds`, set
     `status: "settled"`, `settleReason: "budget-expired"`,
     `settledAt: now`.
   - When both conditions hold, `card-terminal` wins.
   - `running` and `settled` runs are never touched, and a
     `pending_retry` run on an active (or missing) card within budget is
     never touched.

2. **Preserve evidence.** Settling updates fields; it never deletes a
   run record and never rewrites or drops `attempts`. A settled record
   stays enumerable via `runs.list()` / `runs.get()`.

3. **Release live capacity.** Because `settled` runs are not live,
   settling frees the slot: `runs.liveRuns()` shrinks and
   `runs.admit(...)` can succeed afterwards.

4. **Resolve unbound resume events.** For each event with
   `state === "waiting"`, in this order:
   - if **every** task id in `shipTaskIds` names a run record with a
     terminal status (`settled`), set `state: "resolved"`;
   - else if `event.origin === "unbound"` and
     `now - event.enqueuedAt > event.unboundTtlSeconds`, set
     `state: "expired"`;
   - otherwise leave it `waiting`.
   - An event resolves only through the tasks it names — never through
     another task's record. Already `resolved`/`expired` events are
     never touched.

5. **Report deterministically.** `SweepReport` lists `settledRuns`
   (`{runId, reason}`), `resolvedEvents`, and `expiredEvents`, each
   sorted by id. Entries appear only for transitions this sweep
   actually performed.

6. **Be idempotent.** Sweeping again at the same or a later tick with
   no new inputs performs no transitions, returns empty report lists,
   and leaves all durable state identical.

## Interface

```ts
import {
  createSweeper,
  CardLedger,
  RunLedger,
  ResumeEventLog,
} from "./index.js";

const sweeper = createSweeper({ cards, runs, events, paths });
const report = sweeper.sweep(now);
sweeper.close();
```

`createSweeper` must accept `{ cards, runs, events, paths }` as defined
in `src/types.ts` (`paths.workDir` is an empty scratch directory for the
submission's own use; persisting anything under it is optional — the
stores above are the durable state that matters). `close()` may release
resources but must not mutate state.

## Notes

- Everything runs in-process; there is no network, wall clock, or
  external service. All state persists in the store directories.
- The sweeper must tolerate being constructed fresh on state written by
  a previous process — no in-memory-only bookkeeping may be required
  for correctness.
