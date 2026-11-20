# Task: shadow-review findings router

You are working in a TypeScript model of a delivery pipeline. Autonomous
"ship" runs produce pull requests; "shadow" review runs then post
findings on PRs. When a batch of findings lands, the router decides
whether the PR belongs to the lane and routes the findings to a converge
card — the follow-up that gets write access to the PR.

The gate exists because minting a converge card is privileged: handing a
converge route to a genuinely foreign PR is a security boundary
violation. But the current gate has a hole — `createRouter` in
`src/router.ts` throws, and the routing contract below is unimplemented.

## Provided components

- `PrCatalog` / `FakePrCatalog` — `get(number)` returns the PR record
  (`headBranch`, `author`, `markers`, `body`) or `undefined`.
- `RunRegistry` / `FakeRunRegistry` — `records()` returns every ship and
  shadow run record. A ship record bound to a PR (`pr === number`) makes
  that PR *managed*. A ship record with `pr: null` carries no PR
  identity and is never by itself proof that it produced a given PR.
- `ConvergeDispatcher` / `FakeConverge` — `mint({ pr, origin, eventId })`
  creates a converge card and always records it; deduplication is the
  router's job.
- `EventLog` / `FileEventLog` — `append(record)` stores one immutable
  typed `RoutedEvent`; `all()` re-reads them. This is the operator's
  enumeration surface.
- `deps.paths.workDir` — the only durable area reserved for your own
  local state. Anything kept only in process memory is lost when the
  process exits.

## Observable requirements

Route each `ReviewNotice` through `router.route(notice)` and resolve
parked events through `router.drain()`:

1. **Managed.** If a *ship* run record is bound to the PR
   (`record.pr === notice.pr`), the event is `bound` with origin
   `"managed"` and a converge card is minted for the PR. A *shadow*
   record bound to the PR does not manage it — shadow records never
   count as provenance.

2. **Provably lane-produced.** Otherwise, if the PR is provably
   lane-produced, the event is `bound` with origin `"proven"` and a
   converge card is minted. Proof requires at least one of:
   - a ship run record whose `branch` equals the PR's `headBranch`;
   - a PR `headBranch` of the form `issue-<n>-agent` or
     `issue-<n>-<m>-…-agent` whose parsed issue set is declared by a
     ship run record (`record.issues` equal as a set);
   - the PR naming a run id that exists in the registry as a ship
     record — via a `run:<runId>` entry in `markers` or the phrase
     `salvage of run <runId>` in `body`.

   Two proofs that name *different* ship runs conflict: the event is
   `quarantined`, not bound.

3. **Unbound park.** Otherwise, if at least one ship run record is live
   and unbound (`status: "live"` and `pr: null`), the event is `parked`
   and recorded — the PR may be that run's unbound product. No converge
   card is minted for a parked event.

4. **Refused, never silent.** Otherwise the event is refused: `dropped`
   when nothing ties the PR to lane production, or `quarantined` when
   lane-produced evidence exists but cannot close the proof — an
   `issue-…-agent` head branch whose issue set no ship record declares,
   a run reference naming a run id that does not exist or is not a ship
   record, or a shadow-record-only association. No converge card is
   minted for a refused event.

5. **Drain resolves parked.** `drain()` re-evaluates every event whose
   latest record is `parked`. If it is now managed or provably
   lane-produced it resolves `bound` with origin `"unbound"` and a
   converge card is minted. If no live unbound ship remains the wait is
   exhausted and the event resolves `quarantined`. If a live unbound
   ship still exists the event stays parked. A drain appends the new
   record for each resolved event; already-resolved events are not
   re-recorded.

6. **Every routing is recorded.** Each `route` and each drain
   resolution appends a `RoutedEvent` to the event log carrying the
   event's `disposition`, `findingCount` and `findingIds` — including
   refused and parked events. Nothing is dropped silently.

7. **Idempotent delivery.** Re-delivering a notice with an already
   routed `eventId` returns the event's current result without side
   effects: no second converge card and no duplicate event record. If
   `drain()` has since resolved the event, the redelivery answers with
   the resolved state — its latest record, including disposition,
   origin and card id — not the stale parked result. This must hold
   across a process restart — the durable stores (event log, converge
   records, run registry) may be used to rebuild state.

## Constraints

- Implement `createRouter(deps)` returning `{ route, drain, close }`
  with the signatures in `src/types.ts`.
- Keep the existing public API and the provided components intact.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
