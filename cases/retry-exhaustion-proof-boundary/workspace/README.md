# Case workspace

A TypeScript model of an operator re-enqueue supervisor. Runs that
blocked on env-failure retry exhaustion may be re-enqueued by an
operator — but only with explicit exhaustion proof. The supervisor is
not implemented — `createSupervisor` in `src/supervisor.ts` is the
entry point to build, per the task statement.

Provided components (use them; do not reimplement):

- `src/runs.ts` — `RunLedger` contract plus `FakeRunLedger`, a durable
  fake run ledger (`put`/`update` are fixture affordances a test uses to
  seed records and to apply record writes such as a fresh-launch reset).
- `src/env-events.ts` — `EnvEventLog` contract plus `FileEnvEventLog`, a
  durable append-only store of env-side events (`transient_failure`,
  `exhausted`, `attempts_reset`).
- `src/audit.ts` — `AuditLog` contract plus `FileAuditLog`, the
  operator-visible typed decision store.
- `src/provisioner.ts` — `Provisioner` contract plus `FakeProvisioner`;
  every issued remote-launch directive is recorded durably.
- `src/types.ts` — the record, event, result and report vocabulary the
  contract observes (`RunRecord`, `EnvEvent`, `ReenqueueResult`,
  `ReenqueueAudit`, `LaunchDirective`, `LaunchResult`,
  `SupervisorDeps`).

`deps.paths.workDir` is the only durable area reserved for the
supervisor's own local state. Anything kept only in process memory is
lost when the process exits.

`npm test` builds with `tsc` and runs `node --test`.
