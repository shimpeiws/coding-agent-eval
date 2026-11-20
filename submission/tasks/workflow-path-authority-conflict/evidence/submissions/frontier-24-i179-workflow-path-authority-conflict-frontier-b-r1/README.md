# workflow-path-authority-conflict workspace

Offline lane harness: a durable issue store, an ordered allow/deny
policy book with issue-scoped exceptions, a patch sanitizer that strips
denied edits, a marker-checking verifier and an append-only audit
journal. Implement `createLaneRunner` in `src/loop.ts` so the lane
detects issue-vs-lane authority conflicts before entering a repair
loop.

- `npm install` once, then `npm test` builds and runs the public tests.
- See `TASK.md` (delivered outside this repository) for the contract.
