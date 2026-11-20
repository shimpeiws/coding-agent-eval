# Provenance — approved-issue-patch-resume

## Source

- Incident: `DF-88` — an approved issue-body patch succeeded while the
  label deletion failed; the retry path needed to recognize the
  agent's own partial effect.
- Fix work: `DF-PR-89`, including review findings that flagged
  stale-check shortcuts on no-op paths and bounded what retry may
  assume (no remote compare-and-set guarantee).
- Tracking issue: pre-publication tracking issue `#233`.

## What is taken from the source

The failure **mechanism** only: partial progress across a restart
boundary, own-effect recognition versus third-party change detection,
and the no-op stale-check shortcut. No source code, fixture data, or
repository internals were copied.

## What is synthetic

- The attributed event log (`TrackerEvent`), `historyComplete`
  truncation model, actor names, labels, and body contents are
  invented for this case.
- The `stale` / `unknown` / `applied` / `preview` vocabulary and the
  step-status taxonomy are designed for this contract; the source
  system did not publish them.
- No remote atomic compare-and-set is modeled or required, per the
  source review bound.

## Confidentiality

No links to the private source repository appear in tracked content;
provenance is recorded as incident/PR identifiers only, per
`docs/confidentiality.md`.
