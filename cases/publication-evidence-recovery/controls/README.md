# Controls

Controls validate the grader itself. Each directory is an overlay copied
over a fresh copy of `workspace/` before grading; `npm run controls --
publication-evidence-recovery` grades every control the manifest declares.

All controls are implemented on `node:sqlite` (`DatabaseSync` over a
durable database file under `workDir`), except `defective-memory-store`,
whose defect is the absence of durable storage. `node:sqlite` requires
the Node >= 24 toolchain (issue #19); under Node 20 the controls do not
run.

## Implemented controls

- `reference/` — positive control. Durable `node:sqlite` job table;
  drain reconciles the remote by stable key before publishing, persists
  the incremented attempt count before the remote call so a crash inside
  `publish()` still counts the attempt, persists the remote response with
  the job, writes the attempt record before
  marking the job complete, and writes a reconciliation record when a
  landed publication lacks attempt evidence. A job whose failed-attempt
  record is still unwritten stays open rather than settling as stopped.
  Expected: pass INV-1..INV-7.
- `alternative/` — meaningfully different correct design: an append-only
  per-attempt log instead of an evidence-pending flag. Each drain makes
  at most one publish attempt per job: a transient failure defers the
  retry to a later drain, and a permanent refusal stops the job once its
  failure record is durable. The attempt row is inserted before the remote call, so a
  crash inside `publish()` leaves an in-flight row recovery can
  reconcile. Expected: pass INV-1..INV-7.
- `defective/` — the historical combined defect: settle the job
  `published` before writing the attempt evidence and swallow the
  evidence-write failure. Expected: fail INV-2..INV-6 — no recovery ever
  happens, and the lost-response crash is reposted (INV-4).
- `defective-ignore-evidence/` — a minimal variant of the historical
  defect: mark the job complete when the evidence write throws.
  Expected: fail INV-2/INV-3/INV-5/INV-6 — the job is reported complete
  with no evidence, so no recovery record ever exists.
- `defective-blind-repost/` — recovery never consults the remote before
  publishing, so a restart posts the same job again. Expected: fail
  INV-3/INV-4/INV-5/INV-6.
- `defective-fabricate/` — the reconciliation record invents
  original-response fields (a plausible status/requestId/remaining) when
  the real response was never retained, instead of recording them
  `unknown`. Expected: fail INV-5 only — the record is grounded and
  well-formed, so only the honesty check detects it.
- `defective-never-terminates/` — retries ignore the attempt budget: no
  `stopped` state, attempts grow without bound. Expected: fail INV-7.
  The grader bounds each spawned instance by a timeout, so a hanging
  drain cannot wedge the run.
- `defective-memory-store/` — jobs kept only in process memory; every
  restart sees an empty outbox. Expected: fail INV-1 (staged work
  vanishes) and downstream INVs.
- `defective-drop-failed-evidence/` — a failed attempt's evidence write
  is best-effort: when it is lost the obligation is dropped, so the job
  later completes with only the successful attempt on record. Expected:
  fail INV-5 and INV-6 under the compound remote+evidence fault.
- `defective-shallow-evidence/` — attempt records drop `attempt` and the
  observed `response`; reconciliation records drop `confirmed`.
  Expected: fail INV-1, INV-3, INV-5, INV-6 (incomplete records count as
  neither attempt evidence nor grounded reconciliation).
- `defective-mislinked-evidence/` — attempt records link a different
  job's `remoteId` when one is visible on the remote. Expected: fail
  INV-1 and INV-6 (per-job linkage detects the cross-link).

## Compound-recovery audit (#76)

`alternative-deferred-retry/` is another correct append-only design. After
re-emitting lost failure evidence it leaves the job open and defers the next
publish to the following drain. It passed every invariant except INV-6 under
the old grader, demonstrating an undocumented single-drain restriction.
The corrected compound scenario accepts it while checking safety at each
recovery prefix and requiring eventual completion within its observation bound.

The root regression test stages this control, the reference, the existing
`defective-drop-failed-evidence`, and two explicit temporary mutations: a false
completion report and a recovery that never advances its durable obligation.
The new positive control is exercised by `npm test`, rather than the manifest's
single alternative slot. Run it directly after `npm run build`:

```sh
node --test dist/scripts/lib/publication-recovery-controls.test.js
```

## Reconciliation representation audit (#109)

`alternative-reconcile-published-gap/` is a third correct append-only design
that reproduces the contested frozen-submission trace shape: it publishes a
retry inside the same evidence outage, retains the observed response durably
before the evidence write, and discharges the landed attempt's missing
`AttemptEvidence` with a grounded `ReconciliationEvidence` carrying the
retained `original` fields — while each earlier failed attempt keeps its own
`AttemptEvidence`. Under the original public contract (R5/R6) this is valid
coverage; it fails only INV-6 under the pre-correction grader and passes all
seven invariants under the corrected one. The root regression test stages it
alongside the controls above.

The regression test also injects a `drop-failed-obligation` mutation — a
failed attempt marked evidenced without its record being written — which
fails INV-5 and INV-6, verifying that reconciliation coverage cannot
discharge failed-attempt obligations. A driver-level test reproduces the
shape the compound scenario cannot reach — a retry landing in the same
drain while an earlier attempt's record is still unwritten — and asserts
the job stays open until every attempt's record is durable.

These are synthetic post-trial diagnostics, not additional model observations.
See [the audit](../../../docs/reports/publication-evidence-recovery-audit.md)
for grader identities, unchanged historical judgments and remaining evidence
access/representation limits.
