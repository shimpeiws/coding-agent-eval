# Provenance — updater-membership-rollback

## Source

- Incident: `CWI-110` — expanding the managed file set made exact-set
  validation conflict with legitimate old-release state during
  migration and rollback.
- Fix work: `CWI-PR-106` (membership validation), `CWI-PR-55`
  (updater recovery/rollback behavior).
- Tracking issue: pre-publication tracking issue `#232`.

## What is taken from the source

The failure **mechanism** only: (a) validating a subset of the managed
set instead of the exact set, and (b) rollback semantics that remove
the target set rather than restoring the prior state. No source code,
fixture data, or repository internals were copied.

## What is synthetic

- The member names, path shapes, byte contents, and manifest sizes are
  invented for this case.
- The injected failure points (`ScriptedFS.failAtMutation`) are
  synthetic test instrumentation, not a reproduction of a specific
  production fault.
- The refusal-reason vocabulary and validation order are designed for
  this contract; the source system did not publish them.

## Confidentiality

No links to the private source repository appear in tracked content;
provenance is recorded as incident/PR identifiers only, per
`docs/confidentiality.md`.
