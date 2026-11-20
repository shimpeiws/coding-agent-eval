# Provenance — lifecycle-budget-escalation

Maintainer-only; never copied into a prepared agent workspace.

- Opaque source: stock A, F-008, PR #111, rank-3 reserve in #82's incident
  inventory (`docs/candidates/incident-stock.md`).
- Reported original mechanism: per-attempt deadlines and escalation accounting
  violate lifecycle time or cost limits, including retries and pre-dispatch
  failures. This mechanism predates this case.
- Primary access in this pass: the inventory and repository issue #91 only.
  No upstream revision, private execution trace, invoice or failure record was
  independently retrieved/replayed. Original charging rules remain unverified.
- Construction: #91, 2026-11-01. API, tiers, timestamps, time units, receipt ids,
  reservations, report vocabulary, all event traces, solutions, defects and
  grader fixtures are newly synthesized.

## Explicit reconstruction choices

One invocation owns the parent deadline and monetary ledger. Preparation and
execution use one capped attempt deadline. Both consume elapsed fake time;
only dispatched work can supply receipts. A reservation gates admission but
never becomes a bill. A receipt id charges once within its owner lifecycle,
including when dispatch times out. Repeated notifications and failed
preparation never infer extra charges. These rules make the reconstructed
mechanism testable; they are not asserted to be the exact upstream policy.

The account is synchronous: no pending reservations, delayed external charges,
concurrent attempts or persistent recovery. Tier escalation after every retry,
last-tier reuse, half-open deadlines and stop precedence are public synthesized
choices that remove ambiguity rather than hidden grading assumptions.

The first source boundary is parent versus attempt time ownership; the second
is admission versus actual billable work. This distinguishes the case from
durable-review-state's persistence/restart contract and from publication
artifact evidence. The synthetic literal accounting does not copy private
amounts, logs, identifiers or host-specific behavior.

## Difficulty and source review

Expert work is identifying which budget owns each boundary and ensuring valid
escalation still executes after a free pre-dispatch failure without resetting
or double-counting the parent budget. No claim is made that this reduced case
will defeat a frontier model. Solved/invalid outcomes must be retained; do not
change a measured task just to increase its failure rate.

The independent review of source fidelity, the synthesized charging rules and
expert relevance was completed under #98 on 2026-11-02 and is recorded in
`review.md`. The review confirmed the retained mechanism against the #82
ledger; the charging rules stay labeled as synthesized and unverified
upstream, and the human author's own confirmation is recorded as a residual
limit. `case.json` is `ready`; measured trials remain gated on #84's
separately frozen plan.

## Sharing and licence

All included code, event traces and amounts are newly authored synthetic
material under this repository's MIT licence. Receipt ids such as `a`, `b`
and `late` have no private meaning and are not credentials. Toolchain lockfiles
reuse the existing pinned public registry dependencies. No private source
bytes, account information, invoices, machine paths, upstream URLs or external
dataset content is included.
