# Validation — shared-bus-attribution-supervision

Recorded verification runs on `issue-208-agent` (working tree, case
`status: "draft"`). Commands were run from the repository root unless
noted. Root `npm test` was not run (out of scope for this draft).

## Gates

| Command | Result |
| --- | --- |
| `npm ci --prefer-offline` | pass — `added 7 packages in 991ms` |
| `npm run lint` | pass — `tsc -p tsconfig.json --noEmit --strict`, no output |
| `npm run check:workspaces -- shared-bus-attribution-supervision` | pass — `workspace ok (install, build, public tests)`; `workspaces: 0 failure(s), 1 ok` |
| `npm run check:isolation -- shared-bus-attribution-supervision` | pass — `isolation ok (…/cases/shared-bus-attribution-supervision/workspace)` |
| `npm run seed:cache -- shared-bus-attribution-supervision` | pass — `workspace -> seeded`, `grader -> seeded` into `.eval-cache/npm` |
| `npm run prepare:case -- shared-bus-attribution-supervision --out /tmp/sbas-prep` | pass — prepared tree at `/tmp/sbas-prep/repo` |
| `npm run check:isolation -- shared-bus-attribution-supervision --dir /tmp/sbas-prep/repo` | pass — `isolation ok (/tmp/sbas-prep/repo)` |
| `npm run build` | pass — `tsc -p tsconfig.json`, no output |
| `node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js` | pass — `tests 13 / pass 13 / fail 0` (130 s) |

Ordering note: `prepare:case` requires the seeded offline cache, so
`seed:cache` ran before it in practice; both gates pass.

## Public tests (workspace)

`npm test` inside `cases/shared-bus-attribution-supervision/workspace/`:
`tests 14 / pass 14 / fail 0` — scripted-stream replay, pre-subscribe
quiet, post-eof/error quiet, poll latency and call-order consumption,
operation log, evidence sink, event copies, allowlist contents, and the
`run` entry point's stub/report shape.

## Grader unit tests

`npm run test:unit` inside `cases/shared-bus-attribution-supervision/grader/`:
`tests 2 / pass 2 / fail 0` — a contract-conforming flag-injected
implementation passes every invariant, and each defect flag surfaces
exactly its assigned invariant set in-process.

## Control signatures (per-case regression test)

Every control stages over the workspace, passes the isolation scan,
installs offline, passes the staged public tests, and grades with the
expected signature; grading leaves the staged tree byte-identical and
the reference grading replays `reproducible`.

| Control | Graded outcome | Failed invariants |
| --- | --- | --- |
| `reference` | pass | — |
| `alternative` | pass | — |
| `defective` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| `defective-refless` | fail | INV-2, INV-3 |
| `defective-mixed-refs` | fail | INV-2, INV-3 |
| `defective-poll-after-loss` | fail | INV-4 |
| `defective-prompt-before-ready` | fail | INV-1 |
| `defective-subscribe-before-create` | fail | INV-1 |
| `defective-no-abort` | fail | INV-5 |
| `defective-swallow-abort` | fail | INV-5 |
| `defective-message-completion` | fail | INV-2, INV-3, INV-4, INV-6 |
| `defective-refuse-all` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| `starter` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |

`npm run controls` skips this case while `status: "draft"`; the
regression test executes the control table directly.

## Notes

- The two completion-on-idle schedules (`healthyIdlePoll`, and the
  `pollIdleAfter*` family) are timed so a correct implementation cannot
  resolve an idle poll before the scripted stream loss is observable —
  a `completed` outcome there can only come from trusting a poll over
  a dead stream.
- Scenario-time assertions use required partial order (operation
  indices and the prompt-vs-ready tick), never exact tick equality or
  poll counts, so structurally different correct implementations pass.
- The abort clause (INV-5) is judged on every failure path a
  submission reaches; a run that wrongly completes is not charged with
  an abort it never owed.

## Remediation verification — issue #218

Recorded on `issue-218-agent` after the F-1/F-2 repairs. Commands run
from the repository root unless noted.

| Command | Result |
| --- | --- |
| `npm run lint` | pass — no diagnostics |
| `npm run check:isolation -- shared-bus-attribution-supervision` | pass — `isolation ok` |
| `npm run check:workspaces -- shared-bus-attribution-supervision` | pass — `workspace ok (install, build, public tests)` |
| `npm run test:unit` (in `grader/`) | pass — `tests 2 / pass 2 / fail 0`; the new `subscribeEarly` flag fails exactly INV-1 |
| `node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js` | pass — `tests 14 / pass 14` (137 s); `defective-subscribe-before-create` fails exactly INV-1; reference replay `reproducible`; staged trees byte-identical |

Changed assertions: `["create", "subscribe"]` added to the `order`
pairs of `scenarioHappy`, `scenarioReadyLate`, and
`scenarioConnectTimeout`. Control signature changes: one new control
(`defective-subscribe-before-create` → `INV-1`); no existing signature
changed. `case.json` remains `"status": "draft"`.

## Remediation verification — issue #219

Recorded on `issue-219-agent` after the F-3/F-4 repairs. Commands run
from the repository root unless noted. The case has since been
promoted to `"status": "ready"` by #222.

| Command | Result |
| --- | --- |
| `npm run lint` | pass — no diagnostics |
| `npm run check:isolation -- shared-bus-attribution-supervision` | pass — `isolation ok` |
| `npm run check:submission -- shared-bus-attribution-supervision` | pass — `sharing ok` |
| `npm run test:unit` (in `grader/`) | pass — `tests 2 / pass 2 / fail 0`; new flags `abortNoSession`/`timeoutEarly`/`postTerminalLoss`/`cancelFirst` fail exactly `INV-5`/`INV-1`/`INV-4`/`INV-6` |
| `node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js` | pass — `tests 18 / pass 18`; the four new controls fail exactly their declared invariants; positive-control replays `reproducible`; staged trees byte-identical |

New scenarios: `scenarioReadyAtTimeoutBoundary` (ready at exactly
`connectTimeoutTicks` is inside the window → INV-1),
`scenarioTerminalThenError` (post-terminal stream `error` does not
revoke `completed` → INV-4), `scenarioTerminalAtDeadline` (terminal at
`maxTicks` still fails `deadline` → INV-6), and
`scenarioCancelDeadlineTie` (deadline-first at `maxTicks` → INV-6).

New controls: `defective-abort-no-session` → `INV-5`,
`defective-timeout-before-drain` → `INV-1`,
`defective-post-terminal-loss` → `INV-4`,
`defective-cancel-first` → `INV-6`. No existing signature changed; the
`alternative` control was re-ordered to the published deadline-first
rule and still passes all invariants.
