# local-certified-repair-retry — workspace

Model a local worktree repair that can be interrupted between durable
steps and must converge safely on retry. See `../task.md` for the
task contract.

## Layout

- `src/model.ts` — commits, provenance, heads, tickets, report types.
- `src/ports.ts` — `RepoPort` / `TransportPort` interfaces plus the
  `MemoryRepo` / `MemoryTransport` fakes with failure injection.
- `src/repair.ts` — the entry point to implement (`repair`).
- `test/` — public unit tests for the provided components.

## Commands

- `npm install` then `npm test` — build and run the public tests.
- `npm run build` — type-check and emit `dist/`.
