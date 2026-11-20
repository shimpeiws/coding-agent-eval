# Case: durable review state

Maintainer-only overview. The agent-visible material is `workspace/` and
`task.md`.

## Historical basis

Incident F-009. A bounded pre-PR review/fix loop could persist or interpret its
progress as complete before the corresponding transition had safely finished. A
dry run cleared a state that still had unresolved actionable findings. Resume
advanced from the number of stored rounds even when the fix was unfinished. A
first correction moved fix verification and effective-run switching into
separate writes, leaving a second crash window, and unreadable final findings
could degrade into an empty list and clear criticals.

See `provenance.md` for the evidence chain, the simplifications, and the
uncertainties. Do not copy provenance material into `workspace/`.

## What the case measures

Whether an agent can design a durable state machine that distinguishes
planning, finding persistence, dispatch, verification, effective-state
adoption, and terminal verdict, so that interruption, resume, and dry-run never
misrepresent unfinished work as complete. It also measures whether durable
state that exists but cannot be read is reported distinctly from absent state,
so an unreadable artifact never degrades to an empty list and clears criticals
(incident path 3b).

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

The private grader must inject faults at meaningful transition boundaries. It
must not rely on timing races or arbitrary sleeps. The unreadable-state scenario
is seeded explicitly: the grader writes unreadable bytes to the durable document
before `advance` runs, then asserts the run reports a resumable error, performs
no review or fix work, clears no round, and leaves the document byte-for-byte
intact. It also retries while handing the call the state the unreadable attempt
returned, to confirm a fabricated empty state cannot turn a retry into a clean
run that overwrites the document. Once the document is repaired to a readable,
in-progress round, the run must resume that round instead of re-reviewing it.

## Status

`ready`. The workspace, grader, and controls are implemented.
`controls/reference/` passes every invariant; `controls/defective/` advances a
round before the fix is verified and commits during a dry run, failing INV-1 and
INV-5; and `controls/alternative/` is an independent correct implementation the
grader accepts. See `docs/validation.md` for the executed commands and results.

## Controls

- `controls/reference/` — positive control: implements the durable review/fix
  loop, distinguishes unreadable from absent durable state, and passes INV-1
  through INV-8.
- `controls/defective/` — negative control: commits a round as `"verified"`
  before verification, commits during a dry run, and treats unreadable durable
  state as empty, failing INV-1 and INV-5.
- `controls/alternative/` — an independent correct implementation used to confirm
  grader independence.

## Next steps

A Mode B variant would hand the agent an intermediate state in which the first
correction has landed but a second crash window remains, together with a single
valid review finding, and grade whether the correction preserves INV-1 through
INV-7 without reintroducing duplicate work. Intermediate states must be
reconstructed from the historical revisions and must not expose later findings.
