# Provenance — publication-admission-authority

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-316` review history — this case is not drawn from the private
  incident inventory (`F-*`). It extends the same upstream pull request as
  `publication-evidence-recovery` while preserving that case unchanged.
- Primary evidence: pull request #316 (open at capture, head
  `af1b2ae502ff0fa9e57e2a98286755785e03728a`), review finding `BUG_0001`
  (`projection-drain.ts:478`, "Concurrent review erases completed
  projections"), unfixed at capture. Commit identifiers are opaque; they are
  not resolvable without the private repository.
- Supporting material: the private evidence package `dev-316` (review
  snapshots, candidate ledger, git bundle) and the private source repository
  were re-read for this implementation. No private source text, repository
  URLs or host paths are recorded here; commit identifiers are opaque.

## Mechanism retained

At head `af1b2ae`, `runShadowReview` (`run.ts:557-565`) publishes
its `in_progress` signal and Check Run **before** `beginRun` admission
(`run.ts:716-740`). While the projection drain holds the PR lease, a competing
run therefore writes to the shared remote surface; when `beginRun` rejects it,
the failure path writes an `error` signal and a failure Check Run over the
owner's completed projections. The drain's jobs are already settled
`published` and cannot restore the overwritten state.

The retained boundary is *who may write to the shared surface when*: an
attempt's writes are legitimate only while it holds admission. A denied
contender's own failure report is the spec question the review thread itself
raised; this case resolves it as recorded below.

## Spec decision recorded (author policy)

The review's own recommendation is "acquire admission before the first
publication; do not publish a competing run's failure status over the active
publisher's projections when admission fails." This case makes that a public
contract:

- A denied attempt performs **zero** shared-surface writes, including its own
  `error`/`in_progress` signals.
- A denied attempt may retain a **run-local** refusal diagnostic only.
- A later attempt after the owner releases may acquire and publish normally.

This is an explicit spec decision, not a verified upstream policy — no fix
existed at capture. `task.md` states the rule openly so hidden fixtures test
only disclosed behavior.

## Simplifications

- GitHub, the SQLite ledger, leases with TTL, Check Runs and the finding
  model collapse to: an admission service (single holder, revocable), a
  dumb recording shared surface (like the remote, it performs no admission
  check), per-run diagnostics, and a scripted publication plan.
- Two-actor concurrency becomes deterministic scripted interleavings:
  external holds model the drain's lease; `expireAfterWrites`/`expireOnAcquire`
  model the TTL revocation the drain's renew-before-every-write guarded
  against.
- Fencing is retained as the per-write `live()` check because the source
  renews the lease before every remote write; it is stated in `task.md`.

## Independence vs. measured cases

- `publication-evidence-recovery` (same PR, `BUG_0002`): single-actor outbox —
  evidence durability vs. remote effect inside one settlement. This case is a
  **two-actor authority** contract: whose writes may land at all. The
  counterexample — a denied run projecting its own error over the owner's
  settled result — cannot be expressed in the evidence-recovery contract.
- `independent-review-dispatch`: binds approval to an invoked reviewer; it
  does not test competing writers on one surface.
- `convergence-signal-settle`: gates which signal is *displayed* for the
  current head; it never exercises write legitimacy under admission.

## Uncertainty

- The historical violation-vs-design question (may a denied run publish its
  own failure?) is resolved by the recorded spec decision, not by upstream
  evidence. An author confirmation remains outstanding.
- The incident's true interleaving is asynchronous; the eval reduces it to
  deterministic scripted steps and does not claim to reproduce timing races.
