# Provenance — protected-record-sweep

Maintainer-only; never copied to an agent workspace.

- Opaque sources: development incidents recorded as issue/PR numbers
  in the private infrastructure repository (#476 — fixed by merged PR
  #481; #433 — fixed via merged PR #477; #409, #401, #403 — closed;
  #485, #500, #501, #503 — open with concrete reproductions). Selected
  by the 2026-11-02 incident discovery for issue #128.
- Reported incident mechanisms: a new `cleanup_pending` retry path on a
  settle sweep lacked the quarantine exemption sibling paths had, so a
  quarantined record was destroyed under an operator's hold; blocked
  records whose wait resolved had no fold path and accumulated as dead
  weight; a `pending_retry` record survived its parent's archival and
  kept occupying a live capacity slot; a deterministically dead
  selection fingerprint left a record waiting forever with no
  terminalization; one item's I/O failure aborted a whole drain sweep;
  a state-changing action promoted records whose precondition resource
  no longer existed. All predate case construction.
- Construction: #128, 2026-11-03. The disposition vocabulary, the
  record-facts model, the sweep signature, the ports (`examine`,
  `resourceExists`, `reclaim`, `fault`), the reclaim-reason mapping,
  the scenarios, literal expectations, solutions and tests were
  synthesized for this case.
- Primary access: issue summaries, observed reproductions and merged
  fix PR descriptions were read; no private source bytes, execution
  transcripts or host paths were retrieved. The case does not claim
  independent proof of historical model failure.

## Retained boundary and reconstruction decisions

The retained mechanism is the dual obligation of population-level
reconciliation: collect genuinely dead state (per-class reclaim
criteria satisfied) while never destroying protected dispositions —
even when secondary cleanup flags would otherwise match — plus
per-item fault containment and precondition verification before
destructive action. Both directions are judged independently: a sweep
that destroys protected records and a sweep that never reclaims dead
ones are separate defects.

The synchronous port signature collapses the storage, wait-resolution
and resource layers into four ports. The protected set is exactly the
three dispositions the sources establish (`quarantined`, `export-held`,
`foreign-live`); reclaimable classes map one-to-one to observed
reclaimable states. `requiresResource` reduces the precondition check
to an existence oracle so the contract specifies behavior, not resource
plumbing. Injected `examine` faults reproduce the I/O-failure abort
without filesystem access.

There is no claim this reduced contract is intrinsically difficult for
a frontier model. A solved outcome must remain a solved outcome. Do not
make the task more obscure or adjust its grader to manufacture a
failure.

## Sharing and licence

All scripts, payloads, record details and expected values are newly
authored synthetic values. No private source bytes, identifiers, paths,
host data or upstream text are included. Code and documentation are
contributed under this repository's MIT licence; lockfiles reuse the
existing pinned public registry toolchain. No third-party task dataset
is copied.

## Outstanding author review

The independent review of source mapping, expert relevance, public
contract fairness and control signatures required by #128 is not
complete. Status stays `draft` until it is; follow-up measurement then
proceeds under #84's frozen protocol.
