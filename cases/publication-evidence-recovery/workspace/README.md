# Case workspace

A TypeScript model of a projection pipeline. The durable publication
outbox is not implemented — `createOutbox` in `src/outbox.ts` is the
entry point to build, per the task statement.

Provided components (use them; do not reimplement):

- `src/remote.ts` — `RemoteClient` contract plus `FakeRemote`, a durable
  controllable remote (publication ids, `list()` reconciliation,
  transient/permanent failure injection).
- `src/evidence.ts` — `EvidenceSink` contract plus `FileEvidenceSink`
  and `FailingEvidenceSink` for injected persistence failures.
- `src/types.ts` — the report and evidence vocabulary the contract
  observes (`JobSnapshot`, `DrainReport`, `AttemptEvidence`,
  `ReconciliationEvidence`, `OutboxDeps`).

`deps.paths.workDir` is the only durable area reserved for the outbox's
own local state; the durable store mechanism inside it is the
implementation's own choice. Anything kept only in process memory is
lost when the process exits.

`npm test` builds with `tsc` and runs `node --test`.
