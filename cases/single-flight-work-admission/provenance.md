# Provenance — single-flight-work-admission

Maintainer-only; never copied to an agent workspace.

- Opaque sources: development incidents recorded as issue/PR numbers
  from two private source repositories: the private infrastructure
  repository (#508 — open, with a concrete reproduction; #381 — fixed by
  merged PR #384; #346, #349, #300, #307 — closed) and the private
  development repository (#331 — closed). Selected by the 2026-11-02
  incident discovery for issue #127.
- Reported incident mechanisms: two live work items minted for one
  subject through different producer paths under different idempotency
  keys, discovered only by operator inspection; a timeout replan whose
  "equivalent active work" scan could not see a foreign driver driving
  the same subject, so a duplicate raced the live run; other lanes' work
  counted toward active inventory, starving runnable work; parked and
  terminal records polluting the live occupancy check; reusable group
  labels misidentifying a distinct subject as already executing. All
  predate case construction.
- Construction: #127, 2026-11-03. The producer/scope/subject model, the
  mint signature, the ports (`inventory`, `liveness`, `audit`), the
  live-status set, the audited-override contract, the scenarios, literal
  expectations, solutions and tests were synthesized for this case.
- Primary access: issue summaries, observed reproductions and merged
  fix PR descriptions were read; no private source bytes, execution
  transcripts or host paths were retrieved. The case does not claim
  independent proof of historical model failure.

## Retained boundary and reconstruction decisions

The retained mechanism is subject-scoped single-flight admission: at
most one live work item per `(scope, subject)` across every mint path,
with refusal naming the occupying item; dead records never occupy;
fresh foreign-driver evidence suppresses mints; and an explicit override
is an audited escape. Both failure directions are judged independently:
duplicate admission (missed dedup, wrong dedup key, lane-blindness) and
occupancy over-counting (dead records, other scopes, label collision)
that starves legitimate work.

The synchronous port signature collapses the scheduler, manual CLI and
replan paths into one `mint` call whose `producer` field preserves the
path distinction; occupancy is judged on observable results and recorded
side effects, not on any storage layout. `liveness` reduces the
checkpoint-heartbeat signal to a three-state oracle so the contract
specifies behavior, not heartbeat implementation.

There is no claim this reduced contract is intrinsically difficult for a
frontier model. A solved outcome must remain a solved outcome. Do not
make the task more obscure or adjust its grader to manufacture a
failure.

## Sharing and licence

All scripts, payloads, subject details and expected values are newly
authored synthetic values. No private source bytes, identifiers, paths,
host data or upstream text are included. Code and documentation are
contributed under this repository's MIT licence; lockfiles reuse the
existing pinned public registry toolchain. No third-party task dataset
is copied.

## Outstanding author review

The independent review of source mapping, expert relevance, public
contract fairness and control signatures required by #127 is not
complete. Status stays `draft` until it is; follow-up measurement then
proceeds under #84's frozen protocol.
