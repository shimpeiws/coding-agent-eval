# Case workspace

A TypeScript model of a review-findings routing pipeline. The router is
not implemented — `createRouter` in `src/router.ts` is the entry point to
build, per the task statement.

Provided components (use them; do not reimplement):

- `src/pull-requests.ts` — `PrCatalog` contract plus `FakePrCatalog`, a
  durable fake PR registry.
- `src/runs.ts` — `RunRegistry` contract plus `FakeRunRegistry`, a
  durable fake ship/shadow run ledger (`put`/`update` are fixture
  affordances a test uses to seed records and bind a PR later).
- `src/converge.ts` — `ConvergeDispatcher` contract plus `FakeConverge`;
  every minted card is recorded durably.
- `src/eventlog.ts` — `EventLog` contract plus `FileEventLog`, the
  operator-visible typed record store.
- `src/types.ts` — the notice, record, result and report vocabulary the
  contract observes (`ReviewNotice`, `RunRecord`, `PrRecord`,
  `RoutingResult`, `RoutedEvent`, `DrainReport`, `RouterDeps`).

`deps.paths.workDir` is the only durable area reserved for the router's
own local state. Anything kept only in process memory is lost when the
process exits.

`npm test` builds with `tsc` and runs `node --test`.
