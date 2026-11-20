# Task: finding ledger across heads

You are working in a TypeScript model of a review-finding ledger. A review
pass reports findings anchored to file lines. The ledger tracks each finding
as a *concern* — an identity that outlives the line it was found on — and
reconciles its tracking state every time the reviewed head changes:
re-anchoring concerns to their new lines, retiring the ones it can no longer
locate, and resolving, marking outdated, or posting the comments it owns.

`src/ledger.ts` holds the snapshot, anchor, concern, and ledger types, the
deterministic concern identity, the comment marker, and the comparison
contract. `src/reconcile.ts` holds the reconciliation entry point, which
currently throws.

Implement `reconcile` in `src/reconcile.ts`.

## Concern identity

A concern's key is `concernKey`: a deterministic function of the finding's
claim, anchor path, and anchor text — never of the anchor's line number or
of any comment id. The same defect reported on two different heads is the
same concern; two findings with different claims at the same anchor are
different concerns.

## Head comparison

`ReconcileSteps.compare()` reports how the recorded head moved to the new
head. On `status: "ok"` it carries both snapshots and a per-file line
alignment covering every file of the previous head: each old line maps to
its new 1-based line, or to `null` when the line is gone (including every
line of a deleted file). On `status: "unavailable"` no comparison exists —
it is not an empty diff and it says nothing about whether the tracked
concerns still apply.

## Observable requirements

1. When a comparison is available, an active concern's anchor is recorded at
   the new-head line the comparison maps it to — not the line it was
   recorded on, and not a line guessed from offsets.
2. When a comparison is unavailable, the reconciliation defers: it reports
   `"deferred"`, performs no review and no comment actions, and every
   recorded entry, status, anchor, and comment stays exactly as it was.
   Existing findings are preserved; they are never treated as absent. A
   later available comparison reconciles normally.
3. A tracked concern whose anchor line is gone from the new head becomes
   `outdated`: the entry is preserved in the ledger, and its owned comment
   is marked outdated. It is not marked resolved, and it is not left active
   at a stale line.
4. An active concern whose anchor still maps in the new head but which the
   review pass on that head no longer reports becomes `resolved`, and its
   owned comment is resolved.
5. A finding that recurs after a `resolved` or `outdated` entry with the
   same concern key is a new concern: it is posted as a new owned comment
   and tracked as a new active entry. Resolved or outdated history never
   suppresses a new active recurrence, and the old entry stays on record.
6. Two findings with different claims at the same anchor are distinct
   concerns: each is posted and tracked independently.
7. The ledger resolves or marks outdated only comments authored by the
   authenticated `author`, identified by the entry's recorded `commentId`.
   Marker text in a comment body never establishes ownership: a comment by
   another author is never resolved or marked outdated, however it reads.
8. Every finding with no matching active entry is posted through the
   comment port and tracked as a new active entry recording the returned
   comment id.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
