# Controls

Controls validate the grader itself. Each directory is an overlay copied
over a fresh copy of `workspace/` before grading; while the case is a
`draft`, the root regression test
(`scripts/lib/retry-exhaustion-proof-boundary.test.ts`) stages and grades
every control directly rather than `npm run controls`.

## Implemented controls

- `reference/` — positive control. Stateless supervisor: the run ledger
  and env event log are the source of truth; proof is the record flag or
  a same-incarnation `exhausted` event under a `blocked_env` verdict.
  Expected: pass INV-1..INV-5.
- `alternative/` — meaningfully different correct design: a durable
  launch index under `workDir` dedupes re-launches independent of the
  record's `phase`, and proof folds the env-event stream scoped to the
  current incarnation. Expected: pass INV-1..INV-5.
- `defective/` — the historical combined defect: any consumed retry or
  env event counts as exhaustion proof, and the launch path emits the
  directive but skips the reset. Expected: fail INV-1, INV-2, INV-3 — a
  worker fix_env verdict after one retry authorizes while a marker-only
  run with no consumed retries is refused, and stale attempts and stale
  markers survive the fresh launch.
- `defective-verdict-blind/` — the `blocked_env` verdict gate is
  dropped: any marker surface alone authorizes, so a worker-controlled
  `fix_env` or `complete` settle with a stray marker re-enqueues.
  Expected: fail INV-2.
- `defective-stale-marker/` — the marker rule is correct but never
  scoped to the current incarnation: an `exhausted` event from an
  earlier incarnation still authorizes. Expected: fail INV-3.
- `defective-no-reset/` — the proof boundary is correct but the launch
  path never clears carried state or stamps `attempts_reset`. Expected:
  fail INV-3.
- `defective-silent/` — decisions are correct but no audit record is
  appended. Expected: fail INV-4.
- `defective-relaunch/` — every `launchRemote` call mints a new
  directive and incarnation; no replay dedup. Expected: fail INV-5.
