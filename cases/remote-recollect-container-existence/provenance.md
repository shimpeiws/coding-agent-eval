# Provenance — remote-recollect-container-existence

Source incident: private issue `#503` in the private infrastructure repository — a remote-recollect promotion of a
run whose container was already destroyed left reconcile spinning with
no pre-flight existence check. Public tracking issue: #151.

## Observed vs eval-synthetic

Observed from the source issue description (the private upstream
repository is not linked here; only the incident identifier is used):

- `cw-remote-recollect` promoted a quarantined remote run and reset the
  collect budget with no container-existence pre-flight.
- The container had been deleted on the VPS side; the sweep claimed the
  run, retried `cannot inspect container path /runs` ten times over
  ~27 minutes via heartbeats, then self-blocked on
  `block_loop_detected` and an operator discarded it manually.
- The requested structure: pre-flight `container-exists` at the
  recollect entry — present resumes as before; missing refuses to
  resume and guides toward discard without auto-discarding, because
  discard is an operator decision.
- All five smoke containers checked at the time were gone, so
  long-quarantined runs losing their container is realistic.

Eval-synthetic choices:

- Surfaces are durable fakes — a run ledger, a probe registry and a
  JSONL audit journal — not cwctl cards, VPS transport or heartbeats.
- Container existence answers are `present`/`missing`/`unknown`, and a
  seeded container may flip to `missing` after N probes to model a
  mid-flight disappearance; upstream gave only the missing case, the
  vanish timing is a controlled eval-synthetic extension.
- Promotion requires a qualifying probe plus a confirmation probe —
  the incident asked only for "a pre-flight check"; pinning two
  consecutive `present` answers is the eval's deterministic way to
  grade the mid-flight disappearance, not an upstream design.
- `PROBE_BUDGET` (4) and `COLLECT_BUDGET` (10) are synthetic bounds;
  upstream's real retry budget was heartbeat-driven (~10 retries).
- The sweep claim loop and self-block after exhaustion are out of
  scope; the case models only the recollect entry decision.
- `guidance: discard_suggested` is the modeled discard-equivalent
  guidance; the durable discard log makes an automatic discard
  observable.

No live remote access, credentials, network or model calls are used.
