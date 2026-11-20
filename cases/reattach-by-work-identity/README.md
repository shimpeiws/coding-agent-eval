# reattach-by-work-identity

Mode A eval case for #152 (source incident HS-507).

A reattachment check must bind a pending work card to the run actually
doing its work — proven by the run's processed-issue set or its bound
PR's closing-issue list — never by the selector group token inside the
run's slug. A legitimate run whose slug names a different group is
attached, a slug-matching run doing different work is never bound, no
matching candidate yields exactly one launch, re-reattach is an
idempotent no-op within and across lifetimes, non-pending and unknown
cards are refused, and every decision is journaled.

- `workspace/` — agent-visible starter: durable fakes plus a throwing
  `createReattacher`.
- `task.md` — the public contract.
- `grader/` — private behavioral grader driven through a child-process
  driver over durable surfaces only.
- `controls/` — reference, alternative and defective implementations
  with exact failed-invariant signatures (see `controls/README.md`).
- `requirements.md`, `provenance.md`, `validation.md` — maintainer-only.

Status: `draft` — pending independent author review.
