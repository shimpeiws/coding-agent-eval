# Workspace

TypeScript model of a lane-ownership containment supervisor over a card
board. Implement `createLaneSupervisor` in `src/supervisor.ts` against
the contract in `TASK.md` (injected at task time).

## Commands

- `npm test` — build and run the component/API smoke tests
- `npm run lint` — strict typecheck

## Layout

- `src/cards.ts` — durable card ledger with dependency edges,
  ledger-assigned revisions, and an atomic `transact` primitive.
- `src/ownership.ts` — trusted ownership registry; `transfer` is the
  only ownership write path (revision bump + `transferred` event,
  optional compare-and-set on `expectedRevision`).
- `src/capabilities.ts` — durable capability catalog per lane.
- `src/runs.ts` — durable run ledger (`live` / `dead` / `finished`).
- `src/events.ts` — durable append-only event log with `seq` ordering.
- `src/journal.ts` — durable append-only recovery journal.
- `src/types.ts` — record types, journal record types, and the
  `LaneSupervisor` surface.
- `src/supervisor.ts` — the entry point to implement.

Every store constructor also accepts an optional `StoreHooks` argument
(`beforeWrite` / `failWrite`) for race/fault self-testing; normal calls
are unaffected. All ordering is logical (`seq`, `revision`); there is no
wall clock, network, or external service.
