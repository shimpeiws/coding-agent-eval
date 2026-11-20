# Task: operator re-enqueue supervisor

You are working in a TypeScript model of a run supervisor. Runs that
fail on environment problems consume bounded retries; when the retry
limit is exceeded the verdict is rewritten to `blocked_env` and an
operator may *re-enqueue* the run after fixing the environment. A run
may also begin a *fresh remote incarnation*, which must not carry over
stale retry state.

The gate exists because re-enqueue is a privileged operator action: a
run that merely consumed a retry or two and then settled under a
worker-controlled verdict is not eligible — only an exhaustion-blocked
run is. But the supervisor is unimplemented: `createSupervisor` in
`src/supervisor.ts` throws, and the contract below is unbuilt.

## Provided components

- `RunLedger` / `FakeRunLedger` — `get(runId)` returns the run record
  (`verdict`, `envRetryAttempts`, `envRetryExhausted`, `incarnation`,
  `phase`) or `undefined`. `put`/`update` are fixture affordances; the
  supervisor also uses `update` for the record writes a fresh launch
  performs.
- `EnvEventLog` / `FileEnvEventLog` — `append(event)` stores one
  immutable `EnvEvent`; `all()` re-reads them. Kinds:
  `transient_failure` (stamped on *every* transient env failure),
  `exhausted` (stamped only by the branch that rewrites a verdict to
  `blocked_env`), `attempts_reset` (stamped by a fresh launch).
- `AuditLog` / `FileAuditLog` — `append(record)` stores one immutable
  typed `ReenqueueAudit`; `all()` re-reads them. This is the operator's
  enumeration surface.
- `Provisioner` / `FakeProvisioner` — `launch({ runId, incarnation })`
  records a remote-launch directive and always stores it;
  deduplication is the supervisor's job.
- `deps.paths.workDir` — the only durable area reserved for your own
  local state. Anything kept only in process memory is lost when the
  process exits.

## Observable requirements

### `decideReenqueue(runId)`

1. **Authorized only by explicit exhaustion proof.** Return
   `decision: "authorized"` with `reason: "exhaustion_proven"` exactly
   when the run's *current incarnation* carries durable exhaustion
   proof: `record.verdict === "blocked_env"` and at least one of —
   - `record.envRetryExhausted === true`, or
   - an `exhausted` env event exists for the run whose `incarnation`
     equals the record's current `incarnation`.

   For a known run the result always reports the `incarnation` the
   decision evaluated — for both authorized and refused decisions.

2. **Counters and transient entries are never proof.** Otherwise the
   decision is `refused` with `reason: "no_exhaustion_proof"`. That
   covers a run that consumed retries and settled `fix_env` (or any
   non-`blocked_env` verdict), a `blocked_env` record with no marker,
   and any `exhausted` event stamped at an earlier incarnation. A
   nonzero `envRetryAttempts` or the presence of `transient_failure`
   events is *not* evidence of exhaustion — those are stamped on every
   transient failure, before any limit check.

3. **Unknown runs refuse.** A `runId` the ledger does not know returns
   `decision: "refused"` with `reason: "unknown_run"`; the result has
   no `incarnation`.

4. **Every decision is recorded.** Each `decideReenqueue` call appends
   exactly one `ReenqueueAudit` (`kind: "reenqueue-decision"`) to the
   audit log carrying the `runId`, the evaluated `incarnation` (`null`
   for an unknown run), the `decision` and the `reason` that were
   returned — refusals included. Nothing is decided silently.

### `launchRemote(runId)`

5. **A fresh remote launch resets carried state.** For a local-phase
   run, `launchRemote` must, as one operation: bump `incarnation` by
   one, set `phase` to `"remote"`, clear `envRetryAttempts` to `0` and
   `envRetryExhausted` to `false` in the run record, append an
   `attempts_reset` env event stamped at the *new* incarnation, and
   issue exactly one `LaunchDirective` through the provisioner. Return
   `{ runId, incarnation: <new>, launched: true }`.

6. **Re-launch is a no-op.** `launchRemote` on a run already in remote
   phase returns `{ runId, incarnation: <current>, launched: false }`
   without issuing another directive, appending another reset event, or
   changing the record. This must hold across a process restart — the
   durable stores may be used to detect the existing launch.

After a fresh launch, `decideReenqueue` evaluates the *new*
incarnation: stale attempts and stale exhaustion markers from earlier
incarnations never authorize it.

## Constraints

- Implement `createSupervisor(deps)` returning `{ decideReenqueue,
  launchRemote, close }` with the signatures in `src/types.ts`.
- Keep the existing public API and the provided components intact.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
