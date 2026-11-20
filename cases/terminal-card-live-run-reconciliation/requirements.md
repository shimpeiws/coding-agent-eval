# terminal-card-live-run-reconciliation — requirements

Normative requirements for `createSweeper` (`src/sweep.ts`). Each maps to
a graded invariant.

- **REQ-1 (INV-1):** A `pending_retry` run whose card is `archived` is
  settled with `settleReason: "card-terminal"` and `settledAt: now`. The
  record is preserved, never deleted.
- **REQ-2 (INV-2):** Settling releases live capacity: the run leaves
  `runs.liveRuns()`, so `runs.admit(...)` succeeds afterwards.
- **REQ-3 (INV-3):** A `pending_retry` run with
  `now - pendingSince > pendingBudgetSeconds` settles with reason
  `budget-expired` even while its card stays `active`; when both
  conditions hold, `card-terminal` wins. A `pending_retry` run on an
  active card within budget, and `running` / `settled` runs, are never
  touched.
- **REQ-4 (INV-4):** A `waiting` event resolves when every task id in
  `shipTaskIds` names a settled run record — via its own tasks only.
- **REQ-5 (INV-5):** No misbinding: a `waiting` event whose named tasks
  are still live or unknown stays `waiting`; an unbound event with
  `now - enqueuedAt > unboundTtlSeconds` expires (unless it resolved
  first); `resolved`/`expired` events are never touched.
- **REQ-6 (INV-6):** `sweep` is idempotent across process restarts: a
  second sweep performs no transitions, reports empty lists, and leaves
  durable state byte-identical.
- **REQ-7 (INV-7):** Evidence is preserved: settled records remain
  enumerable with their `attempts` history intact; no record is deleted
  or rewritten.

The report lists exactly the transitions the sweep performed, sorted by
id. All state lives in the provided stores; the sweeper must not depend
on in-memory state surviving across `createSweeper` calls.
