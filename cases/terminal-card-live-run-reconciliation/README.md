# Case — terminal-card-live-run-reconciliation

Mode A reconstruction of the terminal-card/live-run reconciliation
defect in `HS-500`, selected in the #144 discovery batch and implemented
for #150. An operator archives a card while its run record stays
`pending_retry`: the stale record keeps occupying live capacity, its
pending budget expires without anything settling it, and an unbound
resume event naming the same task waits forever even though the task
can never come back.

## Status

`ready`: promoted under #163 after the independent readiness review
recorded in `review.md`, and exercised by the frozen `frontier-24`
experiment (six trials; see `docs/frontier-24-batch.md`). The source
issue body was read directly; linked PR diffs and review snapshots
were not fetched, so the record statuses, settle reasons and the
logical-tick clock are stated openly in `task.md` rather than claimed
as upstream-verified.

## Components and controls

The public workspace has a throwing `createSweeper`, types, and three
durable fake stores — a card ledger (`active`/`archived`), a run ledger
with live-capacity admission (`running`/`pending_retry` count live;
`admit` refuses while `maxConcurrentLive` is reached), and a resume-event
log (`waiting`/`resolved`/`expired` with an unbound TTL) — plus component
tests. The private grader drives the submitted sweeper through
short-lived child processes — each spawn executes one batch of steps and
exits, so state carried between batches must live in the durable stores —
and inspects only durable surfaces: each store's `state.json` and
per-step results. The archive scenario replays a no-op sweep in a second
spawn for restart-safe idempotence, and the capacity scenario splits
seeding, sweeping, and admission across three spawns. See
`requirements.md` for the requirement-to-observation map.

The reference is an ordered reconciliation sweep: settle orphaned
pending retries (card-terminal precedence over budget expiry), then
resolve events by their own tasks and expire unbound events past TTL.
The alternative derives a transition plan from an immutable store
snapshot with pure planning functions, applies it once, and records a
durable sweep watermark under `workDir`. The combined defect models the
source failure — pending retries are never reconciled, so capacity
leaks and dependent events wait to expiry. Seven single-mechanism
controls exercise a missing card-terminal check, attempt-history
destruction, unconditional event resolution, retry resurrection,
non-idempotent re-settling, missing budget expiry, and eager settling of
live retries. See `controls/README.md` for target checks.

The grader is a child process with the same in-process submitted-code
model as other synchronous cases. It is not an OS security sandbox.
Missing/compiler/import/runtime failures remain distinguishable from
passing judgments.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/terminal-card-live-run-reconciliation.test.js
npm run check:isolation -- terminal-card-live-run-reconciliation
```

The root regression validates all draft controls directly: controls
expected to pass (and the starter) are installed and run through their
public build/tests, while defective controls are compiled by the
grader's own build step so syntax errors cannot count as successful
defect detection. It checks the starter's judged failure, clean
reference replay and unchanged source/grader identities in fresh
stages. Ordinary controls skip draft cases; after independent review
the manifest's same controls run through `npm run controls`. Recorded
outcomes and identities are in `validation.md`. Private material never
enters an agent workspace.
