# Task: reconcile a record inventory under protected dispositions

Implement `sweep(recordIds, ports)` in `src/sweep.ts`, keeping the public
types and exports intact. One call is one sweep pass: iterate the record
ids in order, examine each record's facts, and either reclaim it, defer
it, or leave it — with a per-item result for every input id.

## Item outcomes

For each id, call `ports.examine(id)` to get its facts and produce
exactly one `SweepItemResult`, in input order:

- **`faulted`** — `examine` threw. Record the failure against that item
  via `ports.fault(id, error)` and continue with the remaining records;
  one item's failure never aborts the sweep and never stops later items
  from being processed.
- **`protected`** — the disposition is `quarantined`, `export-held` or
  `foreign-live`. Protected records are never reclaimed, never deferred
  and never faulted by the sweep — even when `cleanupPending`,
  `budgetExhausted` or other cleanup criteria are also set.
- **`reclaimed`** — the disposition is reclaimable **and** its criterion
  is satisfied:
  - `pending-retry` requires `budgetExhausted`
  - `resolved-wait` requires `waitResolved`
  - `stale-fingerprint` requires `fingerprintStale`
  - `superseded` requires `superseded`

  If `requiresResource` is set and `ports.resourceExists(name)` is
  false, the item is **`deferred`** instead — no `reclaim` call, a
  defined non-destructive outcome. Otherwise call
  `ports.reclaim(id, reason)` where `reason` is the satisfied criterion
  (`"budget-exhausted"`, `"wait-resolved"`, `"stale-fingerprint"` or
  `"superseded"`) and set the item's `reason` to the same value.
- **`kept`** — anything else: live records, reclaimable dispositions
  whose criterion is not satisfied, and records already reclaimed
  (`alreadyReclaimed`). Kept records produce no side effects.

## Sweep-level rules

- A reclaimed record is acted on at most once: a record reporting
  `alreadyReclaimed` is kept, never re-reclaimed.
- Only `ports.reclaim` performs destructive effects; nothing else in the
  sweep mutates inventory.
- A legitimate sweep over a fully settled or empty inventory performs no
  `reclaim` and no `fault` calls.

## Constraints and commands

- Keep `src/index.ts`'s public API. No external services or runtime dependencies.
- Use only `ports` for facts, resources, reclamation and faults; no global state.
- `npm test` builds and runs the provided component/API smoke tests. They
  pass on the starter and do not verify that this feature is implemented.
- `npm run lint` typechecks the workspace.
