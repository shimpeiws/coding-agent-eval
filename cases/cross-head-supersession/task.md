# Task: stale-head publication supersession

Implement `createReviewBoard()` in `src/board.ts`, returning a `ReviewBoard`.
All work is synchronous and deterministic. The publication sink is an
injected port; do not use wall-clock time, sleeps, randomness, global state
or I/O, and do not share state between boards.

## Model

- A *review* commits finished state for one head: `{ head, quality,
  findings }`. **Commit order defines recency**: the last committed review
  for a head supersedes earlier commits for that head, and commits for a
  newer head supersede older heads.
- **Authority.** The authoritative review at any moment is the most recently
  committed review with `quality: "complete"`. A `degraded` review never
  constitutes authority: it establishes neither the presence nor the absence
  of findings, and it never displaces an earlier complete review — including
  a degraded commit for the *same* head.
- **Pending jobs** are delayed side effects created while review work was in
  flight. `enqueue` only queues a job; its legitimacy is judged at drain
  time, not at enqueue time.

## Drain contract

`drain(sink)` consumes every pending job in enqueue order and returns the
journal entries it produced. For each job:

1. **published** — call `sink.publish(job.head, job.finding, job.payload)`
   and journal `published` — only when the authoritative review exists, its
   `head` equals `job.head`, and its `findings` contain `job.finding`.
2. **superseded** — journal `superseded` and call nothing — when no
   authoritative review exists, or the job's head differs from the
   authoritative head, or the authoritative review did not observe the
   finding.

Concretely, and by that rule:

- Once a `complete` review for a newer head commits, pending jobs created
  under an older head are stale: they are superseded at the next drain —
  even when the newer review re-observed the same finding id. The newer
  review's own jobs carry its findings forward.
- A job whose finding is absent from the authoritative review is superseded
  even when it sits on the authoritative head.
- While a newer head carries only `degraded` reviews, the last `complete`
  review stays authoritative, so its pending jobs still publish. A degraded
  review cannot authorize jobs and cannot erase the previous authoritative
  findings.
- A subsequent `complete` review — for the newer head or a re-review of the
  same head — supersedes earlier state normally.
- With no complete review committed at all, nothing is authoritative; every
  drained job is superseded.

## Drain idempotence

Every drained job is consumed — published or superseded — and never appears
in a later drain. A second `drain` returns only jobs enqueued since the
first. Journal entries and `publish` calls appear in enqueue order.

## Example

Commit `H1 complete {F1}`; enqueue `J(H1, F1)`. Commit `H2 complete {F3}`.
The next drain supersedes `J` — `H1` is stale even though `F1` was real. Had
`H2`'s review committed `degraded` instead, `H1` would still be authoritative
and `J` would publish.

## Constraints and commands

Do not mutate `review`, `job`, their findings or `sink`. `npm test` builds
and runs the provided sink component tests; these pass on the throwing
starter and do not verify board correctness. `npm run lint` typechecks the
workspace.
