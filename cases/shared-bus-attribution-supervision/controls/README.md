# Maintainer controls — shared-bus-attribution-supervision

Overlay directories layered over the agent workspace; each supplies a
`src/supervise.ts`. The grader's verdict on each control defines the
expected grading signature of the case — see `../case.json` for the
declared invariants. The expected signatures below were produced by
staging every control through the case's regression test
(`scripts/lib/shared-bus-attribution-supervision.test.ts`).

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct supervisor: an explicit state machine — create, subscribe, drain-until-ready, prompt, then a tick loop that attributes events by the full-reference rule, counts own steps, completes on own terminal or healthy idle poll, and routes every post-create failure through one shared finalizer that aborts and records the result. |
| `alternative` | all invariants pass | Structurally independent implementation — a pure reducer folds each tick's signals and poll resolutions into lifecycle state and declares effects, while a thin supervisor drives the ports and applies them. Shares no helpers with the reference, so the grader cannot be passed only by the reference's shape. |
| `defective` | `INV-1`–`INV-6` fail | The historical combined defect set: prompts before ready, accepts reference-less and mixed-reference events as own, completes on poll-idle after stream loss, completes on message presence, and never aborts or records aborts. |
| `defective-refless` | `INV-2`, `INV-3` fail | Accepts reference-less events as own: a `CANARY-REFLESS` payload enters evidence and unattributed steps consume the budget. |
| `defective-mixed-refs` | `INV-2`, `INV-3` fail | Accepts an event when any defined reference matches: `{ session: own, step: foreign }` events leak payloads, count steps, and a mixed `session-idle` completes the run early. |
| `defective-poll-after-loss` | `INV-4` fails | Keeps polling after `eof`/`error` and completes on the next resolved idle — the poll-idle-after-loss incident shape. |
| `defective-prompt-before-ready` | `INV-1` fails | Dispatches the prompt immediately after `subscribe`, before any `ready` observation. |
| `defective-subscribe-before-create` | `INV-1` fails | Calls `stream.subscribe()` before `client.createSession()` — the ops log starts `[subscribe, create, …]`, violating INV-1's `create < subscribe` edge while everything else stays conforming. |
| `defective-no-abort` | `INV-5` fails | Returns failures without ever calling `abortSession` — the post-creation session is left running. |
| `defective-swallow-abort` | `INV-5` fails | Calls `abortSession` but records nothing — the abort attempt and its outcome are invisible in the evidence. |
| `defective-abort-no-session` | `INV-5` fails | Records the abort attempt but omits the `session` field, so the attempt is not attributed to the run's own session. |
| `defective-timeout-before-drain` | `INV-1` fails | Checks the connect timeout before draining the tick's signals, so a `ready` delivered exactly at the `connectTimeoutTicks` boundary is never observed and the run fails `connect-timeout`. |
| `defective-post-terminal-loss` | `INV-4` fails | Keeps folding signals after the session's terminal within the tick, so a stream `eof`/`error` delivered after it revokes the completed run as `stream-lost`. |
| `defective-cancel-first` | `INV-6` fails | Evaluates `cancelAt` before the `maxTicks` deadline, so a cancellation racing the deadline on the same tick resolves `cancelled` instead of `deadline`. |
| `defective-message-completion` | `INV-2`, `INV-3`, `INV-4`, `INV-6` fail | Treats an attributed `message` as a terminal: completes early wherever own messages precede the terminal, corrupting step counts and evidence order. |
| `defective-refuse-all` | `INV-1`–`INV-6` fail | Refuses to attribute any event: never completes on terminals, never counts steps, never sees session errors — over-refusal that prevents a normal run from completing. |
| `starter` (workspace as shipped) | `INV-1`–`INV-6` fail | `run` is a stub that throws — every observation fails. |

The combined `defective` overlay and `starter` are the two all-fail
baselines. `npm run controls` skips `draft` cases; the per-case
regression test executes this table directly.
