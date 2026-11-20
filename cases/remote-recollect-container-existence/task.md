# Task: pre-flight container existence before remote recollection

You are given a small offline publication harness. A `FakeRunLedger`
holds remote runs and their states; a `FakeContainerProbe` answers
remote-existence checks; a `FileAuditJournal` is the durable audit
trail. Implement `createRecollector` in `src/recollect.ts` so
recollection is **existence-aware**: a quarantined remote run is
promoted only when its container is proven to still exist, and a
missing or uncertain container is refused safely — never auto-discarded
and never spun on.

## Surfaces

- `RunLedger` / `FakeRunLedger` — `get(runId)`, `all()`,
  `update(run)`, `put(run)` (fixture), `discard(runId)` (operator-only).
  A `RemoteRun` has `state` (`quarantined` / `recollecting` /
  `blocked` / `discarded`), `containerId`, `collectBudget` and
  `promotedAt`. `discard` is durable and observable; it exists for
  operators, not for this code path.
- `ContainerProbe` / `FakeContainerProbe` — `probe(containerId)` is the
  only call and every call is durably logged. It answers `present`,
  `missing` or `unknown`. A container may vanish mid-flight: it can
  answer `present` and later answer `missing`. An empty `containerId`
  resolves through the probe like any other id.
- `AuditJournal` / `FileAuditJournal` — `all()`; append via
  `journal.append(record)` on the concrete class.

## Contract

1. **Probe before promote.** Before promoting a quarantined run,
   `recollect` must prove existence through the probe: promotion
   requires **two consecutive `present` answers** — a qualifying probe
   and a confirmation probe — both counted in `probeCount`. Promotion
   on the strength of a single probe, or of no probe at all, is a
   contract violation.

2. **Missing or vanished containers refuse safely.** If the first
   answer is `missing`, refuse with reason `missing_container`. If a
   container answered `present` and a later probe answers `missing`,
   refuse with reason `vanished` — the container went away mid-flight.
   In both cases the run stays `quarantined`, `guidance` is
   `discard_suggested`, and **no discard or destroy is ever issued**:
   discarding is the operator's decision. `probe_inconclusive`
   refusals carry `guidance: null`. Once a `missing` answer arrives
   the container is known-gone: at most one further probe may precede
   the refusal, and `probeCount` always reports the probes actually
   issued.

3. **Probe uncertainty is bounded.** Probe calls per `recollect`
   never exceed `PROBE_BUDGET` (4). If the budget is spent without two
   consecutive `present` answers and without a `missing` answer,
   refuse with reason `probe_inconclusive`; the run stays
   `quarantined`.

4. **Only quarantined runs recollect.** A run in `recollecting`
   state reports `already_recovered` as an idempotent no-op — no
   probes, no state change. A run in `blocked` or `discarded` state
   refuses `not_quarantined`. An unknown `runId` refuses
   `unknown_run`. These state-gate refusals perform no probes and no
   ledger writes.

5. **A successful recollect promotes atomically.** The run's state
   becomes `recollecting`, `collectBudget` resets to
   `COLLECT_BUDGET` (10), `promotedAt` is stamped, and the result is
   `recollected`. The effect is durable across process restarts.

6. **Every call is audited.** Each `recollect` call — success,
   refusal and unknown run alike — appends exactly one
   `recollect-decision` record to the journal, faithfully mirroring
   `runId`, `outcome`, `reason`, `probeCount` and `guidance` of the
   returned result. A refused call consumes no collect budget and
   leaves the run record byte-identical.

## Non-goals

No real remote inspection, no sweep or heartbeat loop, no
container teardown path, and no automatic discard — operator
guidance only.
