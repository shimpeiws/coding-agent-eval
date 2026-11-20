# reattach-by-work-identity — workspace

A small offline intake harness. `FakeCardLedger` holds work-attachment
cards, `FakeRunRegistry` holds worker runs and the durable launch log,
and `FileAuditJournal` is the durable decision trail. All state is
file-backed and survives process restarts.

- `src/types.ts` — shared types.
- `src/cards.ts` — durable card ledger.
- `src/runs.ts` — durable run registry (including `launch`/`launchLog`)
  plus the `slugGroup` diagnostic helper.
- `src/journal.ts` — append-only audit journal.
- `src/reattach.ts` — the reattachment entry point to implement.

See `TASK.md` (delivered outside this repository) for the contract.
`npm test` runs the public component tests; the starter
`createReattacher` throws until implemented.
