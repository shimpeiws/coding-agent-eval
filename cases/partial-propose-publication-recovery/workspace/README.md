# Case workspace

A TypeScript model of a run publication pipeline. The proposer is not
implemented — `createProposer` in `src/propose.ts` is the entry point to
build, per the task statement.

Provided components (use them; do not reimplement):

- `src/remote.ts` — `RemoteHost`, a durable fake remote git host holding
  branches and pull requests, plus the transport errors
  (`DivergedRefError`, `LostAcknowledgementError`). `putBranch`,
  `putPullRequest` and `setFaults` are fixture affordances a test uses to
  seed remote state and script dropped acknowledgements.
- `src/runs.ts` — `RunLedger`, a durable fake local run ledger (`put`
  is a fixture affordance for seeding records).
- `src/types.ts` — the record, result and refusal vocabulary the
  contract observes (`RunRecord`, `PublishRecord`, `AttemptRecord`,
  `ProposeResult`, `Disposition`, `RefusalReason`, `RemoteBranch`,
  `RemotePullRequest`) plus the identity-marker helpers
  (`identityMarker`, `hasIdentityMarker`).

`deps.paths.workDir` is the only durable area reserved for the
proposer's own local state. Anything kept only in process memory is
lost when the process exits.

`npm test` builds with `tsc` and runs `node --test`.
