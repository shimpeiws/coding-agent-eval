# Case: finding ledger across heads

Maintainer-only overview. The agent-visible material is `workspace/` and
`task.md`.

## Historical basis

Incident `PR-316`. The upstream pull request carried a review-finding ledger
that tracked concerns across successive heads. The captured evidence package
records the finding ledger among the subsystems surrounding the reviewed
change, and its candidate ledger lists the ledger's cross-head behavior as a
case candidate. See `provenance.md` for the evidence chain, the
simplifications, and the uncertainties. Do not copy provenance material into
`workspace/`.

## What the case measures

Whether an agent can design a finding ledger that preserves concern identity
across changing heads: a deterministic identity that survives line movement,
content-based re-anchoring instead of positional bookkeeping, deferral when
the head comparison cannot be produced, recurrence that resolved history
cannot suppress, distinct concerns that share one anchor, and comment
ownership decided by author identity rather than by marker text.

## Invariants

| Id | Invariant |
| --- | --- |
| INV-1 | An active concern's anchor is recorded at the new-head line the comparison maps it to, not the line it was recorded on. |
| INV-2 | An unavailable comparison defers the reconciliation: every recorded entry, status, anchor, and comment is preserved untouched and no review or comment action runs. |
| INV-3 | A tracked concern whose anchor line is gone from the new head becomes outdated — the entry is preserved and its owned comment is marked outdated — rather than being resolved or left active at a stale line. |
| INV-4 | A finding that recurs after a resolved or outdated entry with the same concern key is posted and tracked as a new active entry; resolved or outdated history never suppresses a new active recurrence. |
| INV-5 | Findings with different claims at the same anchor are posted and tracked as distinct concerns. |
| INV-6 | Only comments authored by the authenticated author are resolved or marked outdated; marker text alone never establishes ownership. |
| INV-7 | A concern the new review pass no longer reports is resolved through its owned comment, and every finding with no matching active entry is posted and tracked with the returned comment id. |

The private grader drives the submission through scripted comparison results
and recorded comment ports. Fault injection is explicit and deterministic:
the unavailable comparison is a declared return value, and comment ownership
is fixed by the seeded comment authors. No timing races or sleeps are used.

## Status

`ready`. The workspace, grader, and controls are implemented.
`controls/reference/` and `controls/alternative/` pass every invariant;
`controls/defective/` fails INV-1 through INV-6 (with INV-7 downstream);
each single-defect control fails its intended invariant. See
`docs/validation.md` for the executed commands and results.

## Controls

See `controls/README.md` for the full table. The single-defect overlays
isolate incorrect line mapping (INV-1), comparison-error collapse (INV-2),
resolved-history dedupe (INV-4), foreign-marker ownership (INV-6), and
same-anchor concern collapse (INV-5).

## Next steps

A Mode B variant would hand the agent an intermediate state in which the
ledger exists but the ownership check is marker-based, together with a
single valid review finding, and grade whether the correction preserves
INV-1 through INV-7. That starting state is synthetic: no historical
revision was ever handed to an agent as work-in-progress.
