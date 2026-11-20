# planner-mcp-allowlist-enforcement workspace

Offline MCP gate harness: a durable registry of ambient tools, a
planner allowlist, an executor that logs every invocation and write
side effect, and an append-only audit journal. Implement
`createPlannerGate` in `src/gate.ts` so only explicitly allowlisted
tools execute and every denied call is refused before reaching the
executor.

- `npm install` once, then `npm test` builds and runs the public tests.
- See `TASK.md` (delivered outside this repository) for the contract.
