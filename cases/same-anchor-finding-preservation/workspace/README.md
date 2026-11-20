# same-anchor-finding-preservation workspace

A synthetic, offline stand-in for review publication tooling. Completed
verdicts land in a durable `FakeVerdictLog`; the GitHub-visible surface
is a durable `FakeCommentStore` of inline review comments; every publish
decision is journaled to a durable `FilePostJournal`.

Your job is `createPublisher` in `src/publisher.ts` — the contract in
`TASK.md` (injected at task time) is authoritative. The short version:

- Every affirmed finding in a verdict must be visible in the own-authored
  comment text at its anchor; several findings may share one anchor.
- A reworded finding keeps its stable identity (`<!-- finding:<id> -->`
  marker) and updates its existing comment in place — never a duplicate.
- Content-equal republication is a strict no-op; repeated publishes stay
  idempotent, including across process restarts.
- Foreign-authored or marker-unverifiable comments are never edited.
- Every publish decision appends exactly one `post-decision` journal
  record; `planPublish` is a pure dry run.

## Commands

- `npm test` — build and run the public component tests.
- `npm run lint` — strict typecheck.
