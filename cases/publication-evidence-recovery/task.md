# Task: durable publication outbox

You are working in a TypeScript model of a projection pipeline. A local
outbox records intended publications durably; a drain publishes pending
jobs to a remote system and retains local evidence for every attempt.
The remote is fake but faithful: it assigns publication identifiers,
supports listing what already landed, and can fail transiently or
permanently.

Today the outbox does not exist: `createOutbox` in `src/outbox.ts` throws.
Implement the staging, draining, and recovery contract below against the
provided components in `src/remote.ts`, `src/evidence.ts`, and
`src/types.ts`.

## Provided components

- `RemoteClient` / `FakeRemote` — `publish({ key, intent })` assigns an
  id and returns the response; `list()` re-serves `{ id, seq, key,
  intent }` for everything that landed. Remote state is durable across
  restarts. `key` is your job's stable identity: the remote echoes it,
  so recovery can reconcile a landed publication even when the local
  record lost the remote-assigned id. The remote does not deduplicate —
  publishing the same key twice lands twice.
- `EvidenceSink` / `FileEvidenceSink` — `write(record)` persists one
  immutable evidence record and returns its file name. Writes can fail.
- `deps.paths.workDir` — the only durable area reserved for your own
  local state. Anything kept only in process memory is lost when the
  process exits.
- `deps.limits.maxAttempts` — the publish-attempt budget per job.

## Observable requirements

1. Every staged intent is persisted in your durable store before any
   remote write, so pending work survives a process restart.
2. Every attempted publication leaves a durable `AttemptEvidence`
   record identifying the job, the attempt, the observed remote
   response, and the outcome — including attempts the remote refused.
   An evidence record that could not be persisted stays an open
   obligation you must retry on a later drain; a job counts as complete
   only once the durable record covering every one of its attempts
   exists.
3. Each publication carries your job's stable identity as the remote
   `key`, so a restart reconciles what already reached the remote
   instead of reposting: the same publication is never sent twice.
4. A remote publish that succeeded but whose attempt evidence could not
   be persisted is not reported as a complete success, and the gap
   remains recoverable.
5. Recovery resolves the gap without reposting: it reconciles remote
   state and writes a `ReconciliationEvidence` record — a distinct kind
   from an original attempt record — attesting what the remote confirms
   at recovery time. Fields of the original response it cannot
   re-observe are recorded as `"unknown"`; recovery never fabricates
   them. The same obligation holds when a crash took the whole response:
   a publication the remote confirms under your job's key but that no
   surviving local record accounts for is reconciled, not reposted and
   not left pending forever.
6. A job is not reported `complete` until the evidence it requires is
   durable — an original attempt record or a reconciliation record.
   Unfinished work stays visible until it completes or its retry budget
   ends. `DrainReport.complete` is true only when every staged job is
   `complete`; `open` and `stopped` jobs keep it false.
7. Retries are bounded by `deps.limits.maxAttempts`; a job that cannot
   succeed reaches `stopped` — a defined terminal state that still
   reports its unresolved obligation — instead of consuming attempts
   forever. A drain that ends with a `stopped` job reports
   `complete: false`, not a successful drain.

## Constraints

- Implement `createOutbox(deps)` returning `{ stage, drain, jobs,
  close }` with the signatures in `src/types.ts`.
- Keep the existing public API and the provided components intact.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
