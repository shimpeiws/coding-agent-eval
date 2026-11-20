# Independent readiness review — 2026-11-04

Review under #216 of the implementation delivered by #214 and merged in
PR #214 (issue #208). Reviewer: a Devin agent run for #216 in a fresh
session and worktree, independent of the implementation run. This
document records the materials examined, the derived contract, the
grader comparison, the independently executed evidence, and the audit
decision. It is not a model trial and makes no claim about model
behavior. The case stays `"status": "draft"`; readiness promotion is a
human gate.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (23 scenarios at review time; 27 after the
  #219 remediation), `grader/src/runner.ts`,
  `grader/src/driver.ts`
- `workspace/` (types, `ScriptedBus` fixture, ports, throwing starter,
  public tests)
- `controls/` reference, alternative, combined defective, and the
  single-defect overlays (eight at review time; twelve after #218/#219 —
  `refless`, `mixed-refs`, `poll-after-loss`, `prompt-before-ready`,
  `subscribe-before-create`, `no-abort`, `swallow-abort`,
  `abort-no-session`, `timeout-before-drain`, `post-terminal-loss`,
  `cancel-first`, `message-completion`, `refuse-all`)
- `scripts/lib/shared-bus-attribution-supervision.test.ts`

## Derived contract (agent-visible only)

Derived before reading maintainer-only material: `run(job, ports)`
creates one session, subscribes, drains until `ready`, then prompts;
connect timeout prevents prompting and still aborts; attribution
requires an allowlisted kind and every defined reference non-empty and
equal to the owned session; own `step-finish` consumes the budget;
completion is own `session-idle` or a healthy resolved idle poll;
stream loss beats later idle polls; every post-creation failure
attempts exactly one abort whose outcome is recorded; transcript fetch
happens only on completion and can itself fail.

## Scenario → expectation matrix (derived, then compared)

| # | Derived expectation | Grader coverage | Match? |
| --- | --- | --- | --- |
| M1 | create → subscribe → ready → prompt order; prompt only after ready | `scenarioHappy`/`scenarioReadyLate` | **partial — F-2** (create<subscribe unasserted) |
| M2 | No ready within `connectTimeoutTicks` → `connect-timeout`, no prompt, abort | `scenarioConnectTimeout` | yes |
| M3 | Prompt rejected / throws → `prompt-failed` + abort | `scenarioPromptRejected`/`PromptThrows` | yes |
| M4 | `createSession` fails → `create-failed`, no abort | `scenarioCreateFailed` | yes |
| M5 | Foreign / reference-less / empty-ref / mixed-ref / non-allowlisted events ignored; no canary leakage | `scenarioForeignMixed` | yes |
| M6 | Attributed events recorded as `kind:"event"` entries | `scenarioHappy`/`ForeignMixed`/`MessagePresenceOnly`/`SessionError` `evidenceEvents` | **partial — F-1** (task says "may") |
| M7 | Only own `step-finish` consumes budget; foreign/unattributed don't | `scenarioForeignSteps` | yes |
| M8 | Own-step limit reached → `step-budget` failure + abort | `scenarioStepBudgetOwn` | yes |
| M9 | Idle poll after `eof`/`error` never completes → `stream-lost` | `scenarioPollIdleAfterEof`/`PollIdleAfterError`/`PollInFlightAcrossLoss` | yes |
| M10 | `eof` after terminal does not revoke `completed` | `scenarioTerminalThenEof` | yes |
| M11 | Message presence / status-map absence / foreign idle never completes → deadline | `scenarioMessagePresenceOnly`/`StatusAbsent`/`ForeignIdleOnly` | yes |
| M12 | Healthy resolved idle poll completes; transcript fetched once | `scenarioHealthyIdlePoll` | yes |
| M13 | Own `session-error` → `session-error` + abort | `scenarioSessionError` | yes |
| M14 | Abort throw / `aborted:false` → recorded `{result:"failed"}`, original failure preserved | `scenarioAbortThrows`/`AbortFalse` | yes |
| M15 | Transcript fetch failure after terminal → `transcript-failed` + abort | `scenarioTranscriptFailed` | yes |
| M16 | Quiet stream + busy status → `deadline` + abort; cancellation → `cancelled` + abort | `scenarioDeadlineQuiet`/`Cancelled` | yes |
| M17 | Ready exactly at `connectTimeoutTicks`; `error` after terminal; `cancelAt` vs `maxTicks` same tick | none | **gap — F-4** |

## Grader comparison

Scenario coverage of the derived matrix is broad and, per the grader's
own design, judges required partial order only — operation indices
and the prompt-vs-ready tick, never exact schedules or poll counts.
The scripted-bus mirror in `runner.ts` faithfully replicates the
workspace `ScriptedBus` semantics (deliver at-or-before-now, quiet
before subscribe / after eof/error, poll latency, call-order outcome
consumption), and `readyAt` records the tick the submission actually
pulled the ready signal — a genuine observation, not an assumption.

Two contract/oracle mismatches were found:

- **F-1 (blocking)** — `task.md` clause 3 says own events "may be
  recorded" as `kind:"event"` evidence entries, but `evidenceEvents`
  assertions require the exact list (count, order, `session === OWN`,
  verbatim payloads) wherever they appear — e.g. `scenarioHappy` and
  `scenarioForeignMixed`. A contract-literal implementation that
  attributes correctly without recording the optional entries fails.
  Minimal fix: `task.md` wording — "are recorded".
- **F-2 (blocking)** — INV-1's `create → subscribe` edge is unasserted:
  `order` checks only `create < prompt` and `subscribe < prompt`
  (`scenarioHappy`, `scenarioReadyLate`; `problems()`). A
  subscribe-before-create submission passes INV-1 — a false-positive
  hole against the declared invariant. Minimal fix: add
  `["create", "subscribe"]` to the order pairs.

Non-blocking:

- **F-3** — `abortRecorded` requires the abort evidence entry's
  `session === OWN`; `task.md` pins only `kind:"operation"`,
  `name:"abort"`, `payload:{result}`. Low risk; pin or relax.
- **F-4** — untested contract corners: ready exactly at
  `connectTimeoutTicks`, stream `error` after the terminal, `cancelAt`
  vs `maxTicks` on the same tick.

## Control signatures (independently executed)

`node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js`
— see the issue-216 audit report for the fresh run; signature table:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1..INV-6 |
| defective-refless | fail | INV-2, INV-3 |
| defective-mixed-refs | fail | INV-2, INV-3 |
| defective-poll-after-loss | fail | INV-4 |
| defective-prompt-before-ready | fail | INV-1 |
| defective-no-abort | fail | INV-5 |
| defective-swallow-abort | fail | INV-5 |
| defective-message-completion | fail | INV-2, INV-3, INV-4, INV-6 |
| defective-refuse-all | fail | INV-1..INV-6 |
| starter | fail | INV-1..INV-6 |

This table is the audit-time (#216) snapshot; the #218 remediation
adds `defective-subscribe-before-create` → `INV-1` — see the
remediation section below.

`npm run check:isolation -- shared-bus-attribution-supervision` — no
findings.

## Novelty

Re-checked against the closest neighbors: `convergence-signal-settle`
has a single-subject feed with no foreign sessions and no status poll;
`lifecycle-budget-escalation` budgets the run's own ticks with nothing
foreign to exclude; `restricted-content-export` shares only the
canary-leak technique against a document, not per-event ownership on a
live stream; `executor-stage-parity` has no sessions at all. Distinct.

## Source-access limitation (required acknowledgement)

The source implementation was not directly inspected — per
`provenance.md`, behavioral detail came from incident descriptions and
fix summaries; event vocabularies, poll handles, and schedules are
eval-synthetic. This audit acknowledges that limit: provenance was
checked for internal consistency and honest labelling, not against the
original systems.

## Decision

**fix-required** — the case is otherwise strong (broad scenario
coverage, partial-order judgment, honest provenance), but F-1 can
produce a false failure on a contract-literal implementation and F-2 a
false pass against the declared INV-1. Both repairs are small and
well-scoped; re-audit after they land.

## Remediation — issue #218

F-1 and F-2 were repaired on branch `issue-218-agent`; F-3/F-4 remain
open non-blocking follow-ups by the issue's scope.

- **F-1** — `task.md` clause 3 now states that every attributed event
  **is recorded** as a `kind: "event"` evidence entry, upon
  observation and in arrival order, carrying `session` = the own
  session id, `name` = the event's `kind`, and `payload` verbatim when
  the event carries one — including the event that ends the run. This
  matches the `evidenceEvents` assertions exactly (count, order,
  `session === OWN`, verbatim payloads); no grader assertion was
  weakened to remove the discrepancy.
- **F-2** — `["create", "subscribe"]` was added to the `order` pairs
  of all three INV-1 observations: `scenarioHappy`,
  `scenarioReadyLate`, and `scenarioConnectTimeout`. The timeout path
  takes the same edge because the contract requires `subscribe()`
  before a connect timeout can be judged; `scenarioCreateFailed` was
  deliberately left alone since a conforming run legitimately produces
  no `subscribe` op there.
- **New negative control** — `controls/defective-subscribe-before-create`
  calls `stream.subscribe()` before `client.createSession()` and fails
  exactly `INV-1`. It is registered in `case.json` (`singleDefects`),
  the controls table above, and the case regression test; the grader
  unit test gained a matching `subscribeEarly` defect flag with the
  same `["INV-1"]` signature.
- **Expected signature changes** — none. Every pre-existing control
  keeps its declared signature, and the reference and alternative
  controls still pass all six invariants under the strengthened
  assertions.
- **Newly noticed gap (deferred)** — the remediation review surfaced
  one more F-3-class spec gap: the reference (and therefore every
  control, including the new one) records `kind: "diagnostic"`
  evidence entries for allowlist-out `diagnostic` events, while
  clause 3 says foreign events are "never recorded". The grader
  asserts neither direction, so no false judgment is possible today;
  deferred alongside F-3/F-4 — pin the clause or relax it in the
  follow-up.

Verification re-run on the remediation branch: `npm run lint`,
`npm run check:isolation -- shared-bus-attribution-supervision`,
`npm run check:workspaces -- shared-bus-attribution-supervision`,
grader `npm run test:unit` (2/2 pass), and
`node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js`
(14/14 pass — all controls grade to their declared signatures,
reference replay `reproducible`, staged trees byte-identical). Rows
M1 and M6 of the matrix above now grade exactly as specified; the case
awaits the independent re-audit called for in the decision.

## Remediation — issue #219

F-3 and F-4 were repaired on branch `issue-219-agent`, closing the
non-blocking gaps recorded above. The audit's distinctions were
preserved; no existing assertion was weakened.

- **F-3** — `task.md` now pins the abort evidence entry's
  `session = ownSessionId` (it already pinned `kind:"operation"`,
  `name:"abort"`, and `payload:{result}`), matching the `abortRecorded`
  clause the grader has always required. New control
  `defective-abort-no-session` records the abort attempt without the
  `session` field and fails exactly `INV-5`, making the clause
  independently observable.
- **F-4** — the boundary corners are now pinned in `task.md` and
  graded by four new scenarios:
  - `scenarioReadyAtTimeoutBoundary` — a `ready` delivered exactly at
    `connectTimeoutTicks` is inside the connect window. The
    `defective-timeout-before-drain` control checks the timeout before
    draining the tick's signals and fails exactly `INV-1`.
  - `scenarioTerminalThenError` — a stream `error` delivered on the
    same tick as, and after, the session's terminal does not revoke
    `completed`. The `defective-post-terminal-loss` control keeps
    folding post-terminal signals and fails exactly `INV-4`.
  - `scenarioTerminalAtDeadline` — a terminal scheduled exactly at
    `maxTicks` is never observed; the run ends `failed/deadline`
    (INV-6).
  - `scenarioCancelDeadlineTie` — at `maxTicks` the deadline is
    evaluated first: signals scheduled at that tick are not observed
    and `cancelAt === maxTicks` resolves `failed/deadline`, never
    `cancelled`. The `defective-cancel-first` control evaluates the
    cancel first and fails exactly `INV-6`. The `alternative` control
    was re-ordered to the same published deadline-first rule — its
    graded signature is unchanged (still all-pass).
- **Grader unit test** — matching defect flags (`abortNoSession`,
  `timeoutEarly`, `postTerminalLoss`, `cancelFirst`) produce the same
  single-invariant signatures in-process.

Verification on the remediation branch: `npm run lint`,
`npm run check:isolation -- shared-bus-attribution-supervision`,
`npm run check:submission -- shared-bus-attribution-supervision`,
grader `npm run test:unit` (2/2 pass), and
`node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js`
(18/18 pass — all controls grade to their declared signatures,
positive-control replays `reproducible`, staged trees byte-identical).
Every pre-existing control keeps its declared signature.
