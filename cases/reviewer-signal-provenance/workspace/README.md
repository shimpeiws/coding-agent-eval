# reviewer-signal-provenance workspace

Offline converge-gate harness: a scripted signal feed supplies review
signals and check observations on a logical clock, an identity resolver
reports the live reviewer identity, a bound-publication index backs head
recovery, durable dispatch logs record review and fix dispatches, an
append-only audit journal is the decision trail, and a durable state
store holds the supervisor's own bookkeeping. Implement
`createSupervisor` in `src/supervisor.ts` so reviewer identity is
verified before the first poll and only a trusted terminal signal at the
current head proves a review.

- `npm install` once, then `npm test` builds and runs the public tests.
- See `TASK.md` (delivered outside this repository) for the contract.
