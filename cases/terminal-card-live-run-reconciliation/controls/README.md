# terminal-card-live-run-reconciliation — controls

Each control provides `src/sweep.ts`; the grader installs it into a copy
of the workspace before building and grading.

## Passing implementations

- **reference** — an ordered reconciliation sweep: settle orphaned
  `pending_retry` runs (card-terminal precedence over budget expiry),
  then resolve `waiting` events whose named tasks all settled and expire
  unbound events past TTL. Expected to pass every invariant.
- **alternative** — a structurally different snapshot → plan → apply
  design: an immutable store snapshot feeds pure planning functions that
  produce a transition plan, which is applied once; a durable watermark
  under `workDir` records applied sweeps. Expected to pass every
  invariant.

## Defective controls

- **defective** — the historical HS-500 behaviour: the sweep only expires
  unbound events past TTL; `pending_retry` runs are never reconciled, so
  archived cards leak capacity forever and dependent events never
  resolve. Fails INV-1, INV-2, INV-3, INV-4.

Seven single-mechanism controls isolate one defect each:

- **defective-live-forever** — reconciles budget expiry but never checks
  card-terminal state; an archived card's run within budget stays live.
  Fails INV-1, INV-2, INV-4.
- **defective-wipe-history** — settles correctly but rewrites the record
  with an empty `attempts` array. Fails INV-7.
- **defective-misbind** — resolves every `waiting` event unconditionally,
  including events for live or unknown tasks. Fails INV-4, INV-5.
- **defective-retry-resurrect** — detects orphaned retries but requeues
  them (resets `pendingSince`) instead of settling. Fails INV-1, INV-2,
  INV-3, INV-4, INV-5, INV-6.
- **defective-double-settle** — settles correctly but every sweep also
  appends a duplicate `settle` attempt to settled runs and rewrites
  `settledAt`. Fails INV-3, INV-6, INV-7.
- **defective-ignore-budget** — settles card-terminal orphans but never
  expires pending budgets. Fails INV-3.
- **defective-eager-settle** — settles every `pending_retry` run as
  `budget-expired` regardless of card state or budget, abandoning live
  retries and resolving their events. Fails INV-1, INV-3, INV-4, INV-5.
