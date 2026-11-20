# shared-bus-attribution-supervision workspace

Offline shared-bus supervision harness: a session client, an event
stream shared by several sessions, a logical scheduler, and an evidence
sink. Implement `run` in `src/supervise.ts` so one session is supervised
correctly on the shared bus — events are attributed to the supervised
session only when every session reference they carry agrees, completion
follows the terminal/idle contract, failures after session creation are
covered by a recorded abort attempt, and only the session's own steps
consume the step budget.

- `npm install` once, then `npm test` builds and runs the public tests.
- See `TASK.md` (delivered outside this repository) for the contract.
