# Provenance — retry-exhaustion-proof-boundary

Maintainer-only. Never copied into an agent workspace.

- Incident: `HS-506` — a private upstream issue recording a live
  review-detection. No URLs are recorded; the upstream repository is
  private and this repository may become public. Run and PR identifiers
  from the incident are reproduced as opaque ids only in this file; the
  workspace uses fresh synthetic ids.
- Source access: the full issue body was read directly at authoring
  time. The linked upstream PR review comments named in the issue were
  not fetched; the mechanism below is read from the issue's own quoted
  code and reproduction notes.
- Selected for implementation in the #144 discovery batch (ranked
  candidate; implementation issue #147).

## Mechanism retained

Upstream, the operator re-enqueue guard `_cw_env_exhaustion_evidence`
treated `env_failures` non-empty **or** `env_retry_attempts > 0` as proof
that a fix-env verdict had been produced by retry-limit exhaustion. But
the verdict writer stamped `env_failures`/`env_retry_attempts` on *every*
transient env failure, before checking `attempts > limit`. The result:

- A record that consumed a single env retry and then settled under a
  worker-controlled `stop.action=fix_env` verdict passed the operator
  re-enqueue guard, although the spec only allows re-enqueue for
  exhaustion-blocked fix-env records.
- The retry ledger path could also leak stale attempts: a fresh remote
  launch skipped `reset_env_attempts`, so prelaunch attempts survived
  into the new run.

The upstream fix direction (recorded in the issue): limit exhaustion
proof to a marker stamped only by the exhaustion branch (for example
`env_retry_exhausted: true`) and verify the fresh-launch reset path.

## Simplifications

- The upstream Python remediation pipeline is modeled as a run ledger,
  an env-event log, an audit log and a provisioner, all durable fakes.
  GitHub, cards, heartbeats and the real retry loop are dropped.
- "Incarnation" is eval-synthetic: upstream had no explicit counter,
  only the observation that prelaunch state leaked. The case pins the
  reset semantics openly — a fresh launch begins a new incarnation and
  earlier markers are stale — which is what makes "fresh launch does not
  inherit" mechanically checkable.
- Two marker surfaces are allowed (`envRetryExhausted` on the record or
  a same-incarnation `exhausted` event) because the source fix direction
  names either; requiring both would over-constrain the implementation.
- A `blocked_env` verdict without a marker is pinned as refused: the
  issue's guard accepted verdict text as evidence, which is the defect.

## Uncertainty

- The exact upstream data shape of `env_failures` entries is
  paraphrased in the issue; the case models the observable distinction
  (transient stamp versus exhaustion stamp), not the entry schema.
- Whether upstream deduplicated remote-launch calls is unknown; the
  idempotent re-launch requirement (INV-5) is eval-synthetic, added
  because directive replay is the natural way a stale ledger would
  re-leak attempts.
- Post-report upstream state is unknown: the issue records a fix
  direction, not a merged implementation. The defective control models
  the observed guard, not upstream's final patch.
