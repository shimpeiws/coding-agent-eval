# Task: bounded convergence on current-head signals

You are working in a TypeScript model of a post-push convergence gate.
Before a change may be treated as converged, the gate waits for the
external signals its configuration requires — check runs, commit
statuses, and reviews — to report success for the change's current head.

`src/signals.ts` defines the signal model and `SignalFeed`, the port to
the remote the gate watches. `ScriptedSignalFeed` is the provided
deterministic feed double for tests. `src/converge.ts` holds the `converge`
entry point, which is not implemented yet. Implement the convergence
gate.

## Signal contract

- An observation reports `{ surface, name, head, verdict, seq }`.
  `surface` is one of `"check-run"`, `"commit-status"`, or `"review"`;
  `verdict` is one of `"pending"`, `"success"`, or `"failure"`; `seq` is
  the feed's arrival sequence for the observation.
- `expect.signals` lists the signal names the gate requires. A name that
  is not configured never affects the outcome, whatever it reports.
- Each tick is one `feed.poll()` call. `view.head` is the head the remote
  reports at that poll; `view.observations` is the batch that arrived
  since the previous poll, in arrival order. There are no real-time
  waits: the poll count is the gate's logical clock, and `result.ticks`
  reports the number of polls performed.

## Resolution contract

One contract resolves every expected name on every surface:

- Only observations whose `head` equals the head the remote reported at
  the poll they arrived in count. An observation naming any other head
  is ignored — including one that arrives after the remote has already
  moved to a new head.
- When the reported head changes between polls, every observation
  collected so far is discarded and the settle window restarts. Success
  recorded for an earlier head never authorizes convergence for a later
  head.
- For an expected name, observations resolve on the first surface in
  `"check-run"`, `"commit-status"`, `"review"` order that carries at
  least one observation for it; observations for that name on
  lower-precedence surfaces are invisible to the gate. Within the
  winning surface, the observation with the greatest `seq` decides; a
  tie goes to the later-arriving observation.
- An expected name with no retained observation is unresolved. An
  unresolved name is never success: the gate stays pending.

## Outcomes

The gate evaluates its outcome after folding each poll's batch:

- `"failed"` — an expected name resolved to `"failure"`. The outcome is
  permanent: the gate terminates at that poll without waiting out the
  budget.
- `"converged"` — every expected name resolved to `"success"` and the
  resolution then held, all-success and unchanged, for `settleTicks`
  consecutive polls. Only quiet polls count: a poll in which an expected
  name's resolution changed — a different winning observation or a
  different verdict — or the head changed does not count toward the
  window and restarts it. `result.head` is the head the gate converged
  on.
- `"exhausted"` — `maxTicks` polls passed without converging or failing.
  It is a distinct outcome, not a synonym for either of the others, and
  `reason` names the expected signals still unresolved.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
