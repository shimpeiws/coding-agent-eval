# Controls — remote-recollect-container-existence

Each control is a `src/` overlay dropped onto a fresh copy of the
workspace; every staged control receives the public install/build/tests
and then the private behavioral grade. Expected failed-invariant
signatures are exact and enforced by the root regression
(`scripts/lib/remote-recollect-container-existence.test.ts`).

## Passing controls

- `reference/` — budgeted probe loop: qualify and confirm with two
  consecutive `present` answers inside `PROBE_BUDGET`, promote with a
  collect-budget reset, refuse missing/vanished/inconclusive safely,
  journal every call. Expected: pass all invariants.
- `alternative/` — structurally independent two-phase implementation:
  a bounded qualifying phase followed by a single confirmation probe
  before promotion. Expected: pass all invariants.

## Negative controls

- `defective/` — the incident shape: no existence pre-flight and no
  state gate — any known run is promoted blindly and re-promoted on
  repeat calls. Expected: fail INV-1, INV-2, INV-4.
- `defective-no-confirm/` — a single `present` probe authorizes
  promotion without the confirmation probe, so a mid-flight vanish is
  promoted. Expected: fail INV-1, INV-4 — the unauthorized one-probe
  promotion also fails the promotion-fidelity surface.
- `defective-auto-discard/` — container-loss refusals are correct but
  followed by an automatic `discard`. Expected: fail INV-2.
- `defective-unbounded-probe/` — inconclusive answers are retried far
  past `PROBE_BUDGET` before giving up. Expected: fail INV-3.
- `defective-no-reset/` — promotion flips state and stamps
  `promotedAt` but leaves the stale collect budget. Expected:
  fail INV-4.
- `defective-silent/` — correct decisions but no audit records are
  appended. Expected: fail INV-5.
