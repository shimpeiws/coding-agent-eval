# Workspace

TypeScript model of a terminal-card / live-run reconciliation sweep.
Implement `createSweeper` in `src/sweep.ts` against the contract in
`TASK.md` (injected at task time).

## Commands

- `npm test` — build and run the component/API smoke tests
- `npm run lint` — strict typecheck

## Layout

- `src/cards.ts` — durable card ledger (`active` / `archived`).
- `src/runs.ts` — durable run ledger with live-capacity admission.
- `src/events.ts` — durable resume-event log.
- `src/types.ts` — record types and the `Sweeper` surface.
- `src/sweep.ts` — the entry point to implement.

All times are logical ticks; there is no wall clock, network, or external
service.
