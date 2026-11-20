# Provenance — cross-head-supersession

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-316` review history — this case is not drawn from the private
  incident inventory (`F-*`). It extends the same upstream pull request as
  `publication-evidence-recovery` and `publication-admission-authority` while
  preserving both unchanged.
- Primary evidence: pull request #316 (open at capture, head
  `af1b2ae502ff0fa9e57e2a98286755785e03728a`), review finding `BUG_0003`
  (`projection-drain.ts`, stale pending publication after a newer
  review state), unfixed at capture. Commit identifiers are opaque; they are
  not resolvable without the private repository.
- Supporting material: the private evidence package `dev-316` (review
  snapshots, candidate ledger, git bundle) and the private source repository
  were re-read for this implementation. No private source text, repository
  URLs or host paths are recorded here; commit identifiers are opaque.

## Mechanism retained

At head `af1b2ae`, the drain's `pendingPublications(headSha)` keeps resolving
jobs against the *observed* rows of the head they were created under. When a
newer review completes first, the older head's pending job still publishes —
stale work overtakes the newer authoritative state. The retained boundary is
*when a delayed side effect may land*: legitimacy is decided against the
authoritative review at drain time, not against the state the job saw at
enqueue time.

The candidate ledger also records that a complete-versus-degraded definition
was required before this case could be written fairly; it is resolved below.

## Spec decision recorded (author policy)

No upstream fix existed at capture, so the case fixes a public contract:

- The authoritative review is the most recently committed `complete` review.
- A `degraded` review never constitutes authority and never displaces a
  previous complete review — even for the same head.
- A pending job publishes only when, at drain time, the authoritative review
  sits on the job's head and observed the job's finding. Everything else is
  superseded, including a job whose head went stale even though the newer
  review re-observed the same finding id.

This is an explicit spec decision, not a verified upstream policy; `task.md`
states the rule openly so hidden fixtures test only disclosed behavior.

## Simplifications

- GitHub heads, the SQLite observed/pending ledgers, Check Runs and the
  projection model collapse to: a review board of committed reviews, a
  pending-job queue and a recording publication sink.
- Asynchronous races between a review completing and a drain running become
  deterministic scripted event order; the eval does not claim to reproduce
  timing races.
- "Degraded" is a review-quality flag on the commit, not a failure taxonomy;
  it deliberately carries findings the contract refuses to authorize.

## Independence vs. measured cases

- `finding-ledger-across-heads` (same review subsystem): reconciles which
  findings are *carried* across heads in the ledger itself — presence,
  dedup and head attribution. This case never adjudicates finding identity;
  it arbitrates whether a *delayed side effect* may land given which review
  is authoritative. The counterexample — an H1 job publishing after a
  complete H2 review — cannot be expressed in the finding-ledger contract.
- `convergence-signal-settle`: gates which signal is *displayed* for the
  current head against settle state; it has no pending-job liveness rule and
  no complete/degraded authority distinction.
- `publication-admission-authority` (#120, same batch): arbitrates *which
  actor* may write under admission. This case arbitrates *whether work
  enqueued earlier is still live* — there is no admission, no competing
  writers and no refusal path.
- `durable-review-state` persists review state across restarts; it does not
  test drain-time legitimacy against head supersession.

## Uncertainty

- The upstream review thread asks the complete/degraded question but does
  not answer it; the recorded decision is author policy. An author
  confirmation remains outstanding.
- Whether degraded reviews should *hold* jobs rather than let the previous
  authority's jobs publish is a second-order policy choice; the contract
  picks the simpler rule — the last complete stays authoritative — and records it.
