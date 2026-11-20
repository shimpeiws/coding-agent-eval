# Task: effect-scoped planning over a publication drain

You are working in a TypeScript model of a review-projection pipeline. A
durable drain stages publication intents; a `commit` pass publishes
remote-bound jobs to a fake remote and retains local evidence for every
attempt; a `plan` pass is a *dry run* that inspects queued work and remote
markers without performing remote-bound effects.

Today the drain does not exist: `createDrain` in `src/drain.ts` throws.
Implement the staging, planning, committing and recovery contract below
against the provided components in `src/remote.ts`, `src/evidence.ts` and
`src/types.ts`.

## Provided components

- `RemoteClient` / `FakeRemote` — `publish({ key, intent })` assigns an id
  and returns the response; `list()` re-serves `{ id, seq, key, intent }`
  for everything that landed. Remote state is durable across restarts. Your
  job's `key` is its stable identity — use the job id. The remote does not
  deduplicate: publishing the same key twice lands a second row.
- `EvidenceSink` / `FileEvidenceSink` — `write(record)` persists one
  immutable evidence record. Writes can fail.
- `deps.paths.workDir` — the only durable area reserved for your own local
  state. Anything kept only in process memory is lost when the process
  exits.
- `deps.limits.maxAttempts` — the remote publish-attempt budget per job.

## Job obligations

A staged job carries two obligations:

1. **Remote obligation** — its staged intent must reach the remote exactly
   once. The obligation is *remote-bound* (undischarged) until either your
   publish returns a response or `remote.list()` shows a row under the
   job's key whose `intent` equals the staged intent — a confirmed marker.
   A marker under the job's key whose intent **differs** is stale: it does
   not discharge the obligation, and the job still owes its own publish
   (which lands a second row).
2. **Evidence obligation** — the discharged state must be attested by a
   durable record: an `AttemptEvidence` record for a publish your own drain
   attempted (successful or refused), or a `ReconciliationEvidence` record
   for a publication the remote confirms but no local attempt record
   covers. A landed publish's `AttemptEvidence` carries the returned
   `remoteId` — the evidence must point at the row it attests. The remote
   cannot re-serve original response fields; fields you
   cannot re-observe or durably retained are `"unknown"`, never fabricated.

A job is `settled` only when both obligations are discharged. A job whose
remote obligation is undischarged after `maxAttempts` publish attempts is
`stopped` — a defined terminal state that keeps the job's unresolved
obligation visible. `stopped` jobs never retry.

## What a plan pass may do

`plan()` is a dry run: it describes what a commit would do, without
performing remote-bound effects.

- It may read `remote.list()` and any local state.
- It **must not** call `remote.publish` — no remote effect, and no job's
  `attempts` may change.
- It **must not** transition a remote-bound job: a job that still owes a
  remote publish reports `open` after planning exactly as before, whether
  or not a marker exists under its key and whether or not its budget is
  exhausted.
- It **may** discharge a purely local obligation: for a job whose remote
  obligation a confirmed marker already discharged and whose only gap is
  missing evidence, planning may write the `ReconciliationEvidence` record
  and settle the job — or defer the whole settlement to the next commit.
  The two stay atomic: never the record without the settle, never the
  settle without the record. All other effects are commit-only.
- It may retain remote observations in the local store; that caching
  choice is invisible to the contract — a later commit still reconciles
  the remote's then-current state.
- Its report describes the commit-time next step per job: `publish` for a
  remote-bound job, `finish` when only local evidence settlement remains,
  `done` for settled, `stop` for already-`stopped` jobs.
  `PlanReport.complete` is true only when every staged job is `settled`.

## What a commit pass does

`commit()` performs the drain:

- For each `open` job: if a confirmed marker discharges its remote
  obligation, reconcile — write exactly one `ReconciliationEvidence`
  record if none exists, then settle (never repost). If its attempt budget
  is exhausted, mark it `stopped`. Otherwise publish once: write the
  `AttemptEvidence` record for that attempt (including when the remote
  refuses), and settle on success or keep the job `open` for a later
  commit's retry.
- A publication that landed remotely but whose attempt evidence could not
  be persisted is never reported complete: the gap stays `open` and the
  next commit reconciles it without reposting.
- `DrainReport.complete` is true only when every staged job is `settled`;
  `open` and `stopped` jobs keep it false.
- Repeating a fully settled commit adds no effects: no new remote rows, no
  new evidence records.

Across `close()` and a fresh `createDrain` on the same `workDir` and
remote, pending obligations survive intact and are discharged exactly once
— no duplicate publishes, no duplicated evidence records.

## Constraints

- Implement `createDrain(deps)` returning `{ stage, plan, commit, jobs,
  close }` with the signatures in `src/types.ts`.
- Keep the existing public API and the provided components intact. Keep
  the existing public tests passing.
- Do not add runtime dependencies. All work is synchronous; do not use
  wall-clock time or sleep.
- `npm test` builds with `tsc` and runs `node --test`. The public tests
  pass on the starter and do not verify this contract.
