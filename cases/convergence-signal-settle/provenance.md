# Provenance — convergence-signal-settle

## Incident

F-014 — a convergence gate reportedly declared pull requests converged
while their check surfaces were still empty and before reviewer or
status signals had materialized.

Primary evidence (upstream project identifiers):

- Issue #90 — the gate converged a change roughly twelve seconds after
  push while the reported check list was still empty; the absence of
  check runs was read as green instead of as unsettled.
- Issue #151 — expected-signal resolution gap: signals published only as
  commit-status contexts stayed invisible to the expected-checks
  mechanism, and a stale head reference could read a previous commit's
  CI results into the current round.
- Issue #150 — after the settle-window fix, a change reportedly converged
  before its review threads arrived; review materialization was not part
  of what the gate waited on.
- Issues #104 and #152 — the upstream corrections: expected check names
  with a settle window, commit-status contexts participating in
  expected-name resolution, and review-content settling.

## Mechanism retained in this case

- Expected signals are configured by name; an unobserved expected signal
  keeps the gate pending rather than reading as green.
- Check runs and commit-status contexts resolve under one contract; a
  check run takes precedence over a same-named status context (the
  upstream shadowing rule).
- Observations are bound to the head they were reported for; a head
  update discards them and restarts the settle window.
- The gate only settles after the all-success state has held for a
  configured quiet period.
- Failure is terminal and distinct from budget exhaustion.

## Simplifications

- The upstream gate also waits on mergeability, review findings, and a
  review-content margin; this case keeps only the signal-resolution,
  head-attribution, settle, and outcome machinery the invariants need.
- Reviews participate as a third signal surface under the same
  resolution contract; upstream binds reviews to a commit and treats the
  reviewer signal separately.
- Timing is a logical poll count (`settleTicks`, `maxTicks`), not
  wall-clock seconds; scripted feeds replace the remote API so arrival
  order, same-name conflicts, head updates, and budget exhaustion are
  deterministic and sleep-free.
- The upstream carry-forward exception — a prior head's completed check
  satisfying a name after an agent-pushed update — is dropped; the case
  contract forbids stale-head authorization outright.
- Expected names form one flat list resolved across all surfaces;
  upstream split expected check names from the reviewer signal.

## Uncertainty

- The original gate decision records and historical status snapshots
  were not accessible; reported arrival and convergence times come from
  operator accounts corroborated by issue timelines, not from the gate's
  own logs.
- Whether the empty-checks path skipped the wait entirely or read the
  empty list as green is not recorded; this case models the observable
  outcome (premature convergence), which both readings produce.
