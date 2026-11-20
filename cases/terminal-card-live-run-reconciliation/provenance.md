# Provenance — terminal-card-live-run-reconciliation

Maintainer-only. Never copied into an agent workspace.

- Incident: `HS-500` — a private upstream issue recording a live
  reproduction. No URLs are recorded; the upstream repository is private
  and this repository may become public. No upstream card, run or PR
  identifiers are reproduced anywhere; the workspace and every scenario
  use fresh synthetic ids.
- Source access: the full issue body was read directly at authoring
  time. Linked PR diffs and review snapshots were not fetched; the
  mechanism below is read from the issue's own description.
- Selected for implementation in the #144 discovery batch (ranked
  candidate; implementation issue #150).

## Mechanism retained

Upstream, a card was archived after an operator decision (executor
switching). Its run record stayed `pending_retry`: `pending_since` was
2026-10-30 and `pending_budget_seconds` was one day, so by the time the
incident was filed the record had exceeded its budget by more than two
days without transitioning. Because the run iterator counts
`pending_retry` records as live, the stale record kept consuming one
`max_concurrent` slot. In the same system, a resume event for an
already-merged PR carried `ship_task_ids` naming that task with
`origin: unbound`; with no binding present the event stayed `waiting`
even though the task could never resume — bounded only by a seven-day
unbound TTL.

The reconciliation contract retained here:

- A `pending_retry` run whose card is terminal settles to a terminal
  status; the record is preserved as evidence, not deleted.
- Settling releases live capacity — the live-run count drops and the
  freed slot can admit new work.
- A `pending_retry` run past its pending budget settles even when its
  card is still active.
- A waiting event settles via the tasks it names once those runs reach
  terminal state — never by binding to another task's record — and an
  unbound event past its TTL expires instead of waiting forever.
- The sweep is idempotent across restarts and destroys no evidence.

## Simplifications

- The upstream task system, its executor machinery and real scheduling
  are dropped. The model is three durable fake stores: a card ledger, a
  run ledger with live-capacity admission, and a resume-event log.
- Wall-clock time is replaced by a logical `now` tick passed to
  `sweep`; `pendingSince`, `enqueuedAt`, budgets and TTLs are numbers
  on the same clock. This keeps scenarios deterministic and replayable.
- Status vocabularies (`active`/`archived`,
  `running`/`pending_retry`/`settled`, `waiting`/`resolved`/`expired`)
  and settle reasons (`card-terminal`/`budget-expired`) are
  eval-synthetic: the source names `pending_retry`, `pending_since`,
  `pending_budget_seconds`, `max_concurrent`, `origin: unbound` and a
  `waiting` state; the terminal names are stated openly in `task.md`.
- Live capacity is made observable through the provided `admit`
  affordance, which refuses while `maxConcurrentLive` live runs exist —
  the eval-visible form of upstream's `iter_cw_runs` counting.
- `running` records are deliberately outside the settle contract: the
  source incident's orphaned record was `pending_retry`, and whether an
  upstream fix also abandons running records is unspecified. The task
  scopes settlement to `pending_retry` only.
- An event resolves when *all* tasks it names are settled — the
  observable form of "the binding can now be established". Whether
  upstream resumes on a single settled task is unspecified; all-settled
  is the conservative reading and is stated openly.
- "Already-merged PR" evidence is modeled as a settled run record for
  the named task; the case does not model the merge signal itself.
- INV-6 idempotence is not stated as an upstream requirement; it is
  added because a periodic sweep must be safe to re-run and restart.

## Uncertainty

- Whether upstream settles orphaned retries explicitly or lets TTL
  machinery expire them is not specified; the case pins the explicit
  `card-terminal`/`budget-expired` reasons openly.
- Whether upstream's unbound events resolve via the task's run record or
  via a separate binding table is unknown; the case uses the run
  record's terminal status as the settlement evidence.
- The upstream unbound TTL (seven days) is reproduced as a per-event
  `unboundTtlSeconds` field; the exact upstream constant is not pinned
  to the scenario values.
- Post-capture upstream state is unknown: the issue records the desired
  reconciliation, not necessarily a merged implementation. The
  defective control models the described pre-fix behavior — pending
  retries are never reconciled — not upstream's final patch.

## Relation to protected-record-sweep

`protected-record-sweep` exercises a different boundary: a sweep over
protected records that must not regress already-terminal state or touch
frozen records. This case reconciles *across* three stores — card
terminality, run lifecycle, capacity accounting, and event binding —
where the required behavior is to *transition* an orphaned
`pending_retry` record, release its capacity slot, and settle a waiting
event through its own tasks. Non-overlap: protected-record-sweep has no
capacity model, no event log, and forbids transitions this case
requires.
