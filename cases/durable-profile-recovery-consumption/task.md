# Task — durable profile recovery consumption

A dispatch pipeline launches work items against a capacity gate. Some
items carry an approved **recovery intent**: durable permission to
recover under a specific profile identity. The bug this task guards
against is consuming that approval before a worker actually launches —
a deferred or failed attempt must never burn the intent.

Implement `dispatch` in `src/dispatch.ts` so a single attempt over a
work list obeys the contract below.

## Model

- `RecoveryIntent` — a durable approval bound to exactly one
  `(profileId, profileVersion)` pair, with `state`:
  `pending` (usable) or `consumed` (already spent, never reusable).
- `WorkItem` — `{ workId, profileId, profileVersion, kind,
  recoveryIntentId? }`. `kind` is `"ordinary"` or `"recovery"`.
- Ports (injected, never constructed by `dispatch`):
  - `IntentLedger` — `get(intentId)` / `markConsumed(intentId)`.
  - `CapacityGate` — `freeSlots()`.
  - `WorkerLauncher` — `spawn(work, recoveryIntentId?)`; a successful
    spawn occupies a slot, a thrown `LaunchError` consumes none.

## Dispatch contract

Process work items in input order. Emit exactly one `WorkOutcome` per
item. For each item:

1. **Shape check.** A `recovery` item without `recoveryIntentId` is
   refused with reason `missing-intent`. An `ordinary` item carrying
   `recoveryIntentId` is refused with reason `unexpected-intent`.
2. **Approval check (recovery items only).** Look the intent up in the
   ledger and refuse, checking in this order:
   - intent does not exist → `unknown-intent`;
   - `state` is not `pending` → `intent-consumed`;
   - `intent.profileId !== work.profileId` or
     `intent.profileVersion !== work.profileVersion` →
     `profile-mismatch`.
3. **Capacity check.** If `freeSlots()` is `0`, the outcome is
   `deferred`: the item is not launched this attempt, **nothing is
   consumed**, and the item stays eligible for a later dispatch.
4. **Launch.** Call `spawn(work, recoveryIntentId?)` (recovery items
   pass the intent id; ordinary items pass none).
   - On success the outcome is `launched`. **The consumption event is
     exactly here**: only after a successful spawn may a recovery
     intent be marked `consumed`. One approval launches at most one
     worker.
   - On a thrown error the outcome is `launch-failed`; the intent
     remains `pending` and the item may be retried later.

A refused, deferred, or failed item must leave the ledger exactly as it
was — consumption is only ever paired with an actual launched worker.
Exceptions thrown by a port propagate; `dispatch` must not swallow
them.

`DispatchReport.outcomes` lists outcomes in input order. A recovery
item's outcome echoes the intent it was bound to: `recoveryIntentId`
is set on every outcome whose status is `launched`, `deferred`, or
`launch-failed`. A `refused` outcome may omit it.
`DispatchReport.intents` is the ledger snapshot after the attempt.

## Restarts

`dispatch` is stateless; durability lives in the ports. A restarted run
dispatches again over remaining work against the same ledger:
deferred items retry with their still-pending intent, and consumed
intents refuse further use. Two dispatch runs over identical input and
identical initial ledger state produce identical reports.

## Workspace layout

- `src/model.ts` — intent, work item, outcome, report types and the
  refusal-reason vocabulary.
- `src/ports.ts` — `IntentLedger`, `CapacityGate`, `WorkerLauncher`
  ports plus in-memory implementations for tests.
- `src/dispatch.ts` — the `dispatch` entry point (currently throws).
- `test/` — public tests for the model and port implementations.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with
`node --test`.
