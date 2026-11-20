# Controls

Controls validate the grader itself. Each directory is an overlay copied
over a fresh copy of `workspace/` before grading; while the case is a
`draft`, the root regression test
(`scripts/lib/unbound-shadow-findings-provenance.test.ts`) stages and
grades every control directly rather than `npm run controls`.

## Implemented controls

- `reference/` — positive control. Stateless router: the durable event
  log is the source of truth for every event's latest disposition, so
  redelivery dedup and parked resolution survive restarts without a
  private index. Provenance collects verified claims (branch claim,
  issue-set/branch correspondence, `run:` marker / salvage reference)
  against unverifiable signals; exactly one distinct claimed ship run
  binds, more than one quarantines. Expected: pass INV-1..INV-7.
- `alternative/` — meaningfully different correct design: a durable
  decision index under `workDir` (not the log) dedupes redeliveries and
  drives drain, and provenance is a fold over typed claim objects.
  Expected: pass INV-1..INV-7.
- `defective/` — the historical combined defect: only managed-bind and
  unbound-park exist; an unmanaged PR with no live unbound ship is
  dropped silently with no record. Expected: fail INV-2, INV-4, INV-5,
  INV-6 — proven PRs are dropped, refused events leave nothing,
  route-time quarantine never happens, and drain cannot resolve a
  parked event through later provenance.
- `defective-bind-all/` — binds every cataloged PR unconditionally.
  Expected: fail INV-3, INV-4, INV-5, INV-6.
- `defective-shadow-managed/` — a shadow record bound to the PR counts
  as managing it. Expected: fail INV-3, INV-4, INV-5.
- `defective-drop-findings/` — typed records are appended but the
  findings payload is dropped (`findingCount: 0`, empty ids). Expected:
  fail INV-4.
- `defective-przero-bind/` — a ship record carrying no PR identity
  (`pr: null`) still counts as a claim on any PR. Expected: fail INV-2,
  INV-3, INV-4, INV-5, INV-6.
- `defective-park-converge/` — a parked event already mints the converge
  card. Expected: fail INV-3, INV-5, INV-6.
- `defective-no-park/` — unproven events refuse immediately even while a
  live unbound ship exists. Expected: fail INV-4, INV-5, INV-6.
- `defective-replay-duplicate/` — no redelivery dedup: a replay re-decides,
  re-mints and re-records. Expected: fail INV-1, INV-7.
