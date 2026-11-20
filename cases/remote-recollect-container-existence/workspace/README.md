# remote-recollect-container-existence — workspace

A small offline harness for remote-run recollection. `FakeRunLedger`
holds remote run records, `FakeContainerProbe` answers existence
checks, and `FileAuditJournal` is the durable decision trail. All state
is file-backed and survives process restarts.

- `src/types.ts` — shared types.
- `src/runs.ts` — durable run ledger (including the operator-only
  `discard` affordance).
- `src/probes.ts` — durable container probe with a per-call log.
- `src/journal.ts` — append-only audit journal.
- `src/recollect.ts` — the recollection entry point to implement.

The authoritative contract is `TASK.md`, injected next to this
workspace at task time. `npm test` runs the public component tests;
the starter `createRecollector` throws until implemented.
