# Provenance — local-certified-repair-retry

## Source

- Incident: `CW-359` — review found the local repair path could fail
  after detach/apply but before branch deletion, leaving the next
  retry to collide with stale repair state.
- Fix work: `CW-PR-361`, including review findings that a stale
  sidecar could veto a provably owned commit.
- Tracking issue: pre-publication tracking issue `#234`.

## What is taken from the source

The failure **mechanism** only: repair interruption between durable
git steps, ownership proof before claiming interrupted state, and a
sidecar that must not override stronger current provenance. No
source code, fixture data, or repository internals were copied.

## What is synthetic

- The fake git object store, deterministic `commitSha` derivation,
  provenance stamping, transport log, and the `published` /
  `already-done` / `refused` / `unknown` vocabulary are invented for
  this case.
- Branch names, ticket/agent ids, messages, and tree contents are
  invented.
- The `deleteBranch`-then-`setBranch` pipeline mirrors the source
  incident's "before branch deletion" interruption point but does not
  reproduce its code.

## Boundary with the existing case

`partial-propose-publication-recovery` grades remote publication
acknowledgement loss (push/PR identity on a git host). This case
grades local repair-interruption: certified-commit provenance,
detached-HEAD ownership, foreign-state preservation, and sidecar
advisory precedence — a distinct contract over a distinct model.

## Confidentiality

No links to the private source repository appear in tracked content;
provenance is recorded as incident/PR identifiers only, per
`docs/confidentiality.md`.
