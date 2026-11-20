# Task: trusted reviewer identity before review signals

You are working in a TypeScript model of a converge supervisor. When a
converge request arrives for a pull request, the supervisor asks the
request's reviewer to review the change's head, then polls a remote
signal feed until it can decide the request: the trusted reviewer's
terminal signal plus green expected checks mean the change converged;
anything else must fail safely and never silently.

The gate exists because review provenance is a trust boundary: a signal
is only as good as the identity that produced it. Implement
`createSupervisor` in `src/supervisor.ts`. The entry point currently
throws.

## Surfaces

- `ConvergeRequest` — `{ pr, reviewer?, head? }`. `reviewer` is the
  reviewer identity `{ botId, login }` the request carries; `head` is
  the head stamp the request carries, when present.
- `IdentityResolver` — `resolve(claimed)` returns the *live* identity
  registered for the claimed identity, or throws when the lookup fails.
  `ScriptedResolver` is the provided double.
- `SignalFeed` — `poll()` returns `{ tick, head, signals, checks }`.
  `tick` is the logical time of the view; `head` is the live head the
  remote reports; the batches are what arrived since the previous poll,
  in arrival order. `ScriptedSignalFeed` is the provided double.
- `PublicationIndex` — `lookup(pr)` returns the bound publication
  `{ pr, head }` for the pull request, `undefined` when none exists, and
  throws when the lookup fails. `FakePublicationIndex` is durable.
- `ReviewDispatcher` / `FixDispatcher` — `dispatch(...)` appends a
  durable record; `records()` re-reads them. `FileReviewDispatcher` and
  `FileFixDispatcher` are the provided durable doubles.
- `AuditJournal` / `FileAuditJournal` — `append(record)` stores one
  JSON record; `all()` re-reads them. This is the decision trail.
- `StateStore` / `FileStateStore` — durable `get`/`put` key-value
  storage reserved for the supervisor's own bookkeeping. Anything kept
  only in process memory is lost when the process exits.

## Contract

### Preflight — before any poll

1. **Identity is verified before the first poll.** If `request.reviewer`
   is absent or its `botId` or `login` is empty, the run refuses:
   append `identity_refused` with `reason: "missing_config"` and return
   `refused_identity`. Otherwise call `resolver.resolve(request.reviewer)`:
   if it throws, `identity_refused` with `reason: "resolver_failure"`;
   if the returned live identity differs from the claimed one in `botId`
   or `login`, `identity_refused` with `reason: "identity_mismatch"`. All
   three end the run as `refused_identity` with `polls: 0` and no review
   dispatch. On a match, append `identity_verified` carrying the live
   `botId` and `login` exactly once. A run that refuses without a claim
   never calls the resolver.

2. **The head stamp is established before gating.** If `request.head` is
   a non-empty string it is the recorded head; the publication index is
   not consulted. If the stamp is absent or empty, consult
   `publications.lookup(request.pr)`: a bound publication whose `pr`
   equals the request's restores the head — append `recovered_stamp`
   with the restored `head` and a `warning` record with
   `code: "head_stamp_missing"`, and use the restored head as the
   recorded head. Any other lookup outcome refuses: append
   `refused_stamp` with `reason` `"lookup_failure"` (threw),
   `"no_binding"` (no publication), or `"binding_mismatch"` (the bound
   `pr` differs), plus the same `warning`, and return `refused_stamp`
   with `polls: 0`. A missing stamp is never silently substituted by a
   head from anywhere else.

3. **A review is fired exactly once per (pr, head).** When the feed
   first reports a head as current, dispatch
   `reviews.dispatch({ pr, head, reviewer: liveIdentity })` and append
   `review_dispatched` with `pr`, `head`, and `botId` — unless the
   durable records already hold that dispatch, in which case neither the
   dispatch nor the record repeats. The head recorded in
   `review_dispatched` always equals the head the dispatch was fired
   for. A head change re-evaluates for the new head: the new head gets
   its own single dispatch.

### The poll loop

Each iteration performs one `feed.poll()`; `result.polls` counts them.
`view.tick` is the logical time of that poll — all deadlines below are
measured in ticks. `view.head` is the live head: signals and
observations naming any other head are ignored. When the reported head
changes, everything the run tracks is re-evaluated for the new head;
state is kept per head, so returning to a previously reported head
resumes its evaluation. The head's first-reported tick is its
registration epoch.

4. **Only a trusted terminal at the current head proves a review.** A
   signal is *trusted* when its `author` equals the verified live
   identity in both `botId` and `login` — a matching login under a
   different bot id is foreign, and so is a matching bot id under a
   renamed login. A trusted `terminal` signal at the current head marks
   the review proven for that head. A foreign signal never proves a
   review and never authorizes a fix dispatch.

5. **Foreign progress is classified, bounded, and never waits forever.**
   A foreign `progress` signal at the current head opens a *stream*
   keyed by (author identity, head): append `foreign_progress` once per
   stream, carrying the author's `botId` and `login`, the `head`, and
   the signal's `seq`, and remember the tick it arrived on. When a
   `terminal` signal from the *same* author at the *same* head arrives
   with a greater `seq` than the open progress, that stream is
   superseded: append `superseded_foreign` with the author `botId`,
   `login`, `head`, and the superseding `seq`, and the run ends
   `provenance_attention` — a bounded halt, not a review success, and no
   fix dispatch. A terminal from a different author, or at a different
   head, supersedes nothing. A foreign `terminal` that arrives with no
   open progress closes that stream quietly: it authorizes nothing and
   appends no audit record. A
   stream still open when `view.tick` exceeds `arrivalTick +
   untrustedTicks` ends the run as `untrusted_timeout`.

6. **Expected checks distinguish never-registered from running.** Only
   observations for names in `expectChecks` at the current head count;
   for one name the observation with the greatest `seq` decides. Each
   status change appends `check_transition` with `name`, `head`, the new
   `to` status (`"running"`, `"success"`, `"failure"`, `"missing"`), and
   `tick`.

   - An expected check never observed while `view.tick` is at most
     `headFirstSeenTick + registrationWindowTicks` is *pending*: it
     keeps the run waiting and is never success.
   - Still unobserved once `view.tick` exceeds that bound, the check is
     *missing*: append its `check_transition` to `"missing"` once and
     stop waiting for it. Missing is never converged. If the check
     registers later it is treated normally from then on — its observed
     statuses gate and resolve like any registered check — but the
     missing mark stands.
   - A registered `running` check keeps gating past the registration
     window; it is never silently promoted to success. If `view.tick`
     exceeds `effectiveStart + checkDeadlineTicks` while it is still
     running the run ends `exhausted`.
   - A check's *effective start* is its claimed `startedAt` when the
     observation carries one. When it does not, the supervisor assigns
     the observation tick as the start, persists that assignment per
     (head, check name) in durable state, and appends
     `check_start_assigned` with `name`, `head`, and `start` — exactly
     once per (head, check name), ever. A later observation without a
     `startedAt` — including in a later process lifetime — reuses the
     persisted assignment; it is never re-assigned and never
     re-recorded.

7. **Outcomes.** After folding each poll's batches, the run ends at the
   first of these conditions that holds, in this order:

   1. `failed` — an expected check resolved `failure` at the current
      head.
   2. `provenance_attention` — a supersession was recorded at the
      current head. Provenance attention takes precedence over review
      success in the same evaluation.
   3. `untrusted_timeout` — an open foreign progress stream at the
      current head exceeded its deadline.
   4. `converged` — the review is proven at the current head, every
      expected check resolved `success` at the current head, and no
      expected check carries a missing mark at the current head. A
      converged run fires one fix dispatch: `fixes.dispatch({ pr, head })`
      plus a `fix_dispatched` audit record with `pr` and `head`, exactly
      once per (pr, head).
   5. `degraded` — the review is proven at the current head, at least
      one expected check carries a missing mark at the current head, and
      every expected check is decided: observed-success, or
      missing-and-still-unobserved. A check still pending inside its
      window or still `running` keeps the run waiting. `degraded` is not
      success and fires no fix dispatch.
   6. `exhausted` — a registered check still `running` exceeded
      `checkDeadlineTicks`, or `maxPolls` polls passed without any of
      the above.

   When the run ends — at any outcome, including the preflight refusals
   — append `run_completed` once, carrying `outcome`, `head`, `polls`,
   and the last polled `tick` (`0` when no poll happened).

8. **The decision trail never double-records.** Every audit record kind
   above is appended exactly once: a record identical in every field
   never appears twice in the journal. Replaying an identical decision
   sequence in a later process lifetime — the same feed views, the same
   request — appends nothing to the journal and performs no second
   review or fix dispatch. State transitions to a *different* state are
   recorded, not folded away.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies, and do not touch the real clock, the
  network, or sleeps: `view.tick` is the only logical clock.
- `npm test` builds with `tsc` and runs `node --test`.
