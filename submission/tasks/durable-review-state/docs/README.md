# durable-review-state

## What this task measures

Whether an agent can design a durable state machine that distinguishes
planning, finding persistence, dispatch, verification, effective-state
adoption, and terminal verdict, so that interruption, resume, and dry-run
never misrepresent unfinished work as complete. It also measures whether
durable state that exists but cannot be read is reported distinctly from
absent state, so an unreadable artifact never degrades to an empty list
and clears criticals.

Historical basis (opaque incident id `F-009`): a bounded pre-PR review/fix
loop could persist or interpret its progress as complete before the
corresponding transition had safely finished. A dry run cleared a state
that still had unresolved actionable findings. Resume advanced from the
number of stored rounds even when the fix was unfinished. A first
correction moved fix verification and effective-run switching into
separate writes, leaving a second crash window, and unreadable final
findings could degrade into an empty list and clear criticals.

## Invariants

| Id | Invariant |
| --- | --- |
| INV-1 | A transition that has not safely finished is not represented as completed. |
| INV-2 | Resume continues from a valid durable state. |
| INV-3 | Work that already completed is not unnecessarily repeated. |
| INV-4 | A partial failure does not silently skip required work. |
| INV-5 | A dry run does not commit an unintended state transition. |
| INV-6 | Repeated resume attempts preserve correctness. |
| INV-7 | Verification and review outcomes remain bound to the appropriate round. |
| INV-8 | The workflow reaches a valid terminal state when all required work succeeds. |

## Package layout

- `task/` — the agent-visible starter repository; `TASK.md` is the task
  statement.
- `grader/` — the frozen grader used for the recorded verdicts. It injects
  faults at transition boundaries (no timing races or sleeps), including
  an explicitly seeded unreadable durable document: the run must report a
  resumable error, perform no review or fix work, clear no round, and
  leave the document byte-for-byte intact.
- `controls/` — `reference/` and `alternative/` pass every invariant;
  `defective/` advances a round before the fix is verified and commits
  during a dry run, failing INV-1 and INV-5. `controls/EXPECTATIONS.json`
  records each control's declared role and observed verdict.
- `evidence/` — the frozen judged submissions, recorded verdicts, and
  `SHA256SUMS` for replay; see `evidence/README.md`.

## Observed failure

Two Opus submissions cleared rounds without persisting resolved findings
(INV-5/8). Per-trial outcomes are in `evidence/verdicts/`.
