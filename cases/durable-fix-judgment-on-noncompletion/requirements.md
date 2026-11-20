# Requirement-to-invariant map

| Public requirement | Graded invariant | Deterministic observation |
| --- | --- | --- |
| Non-completed outcomes retain the decision and do not wait | INV-1 | Replay timed_out, failed, aborted; inspect durable judgment, discharge flag, retry state, and wait calls |
| Retry learns previous outcome and deadline scope | INV-2 | Persist a deadline outcome in the fake ledger, start a later round, and inspect dispatcher input |
| Completion consumes the decision and clears retry state | INV-3 | Complete after a failed attempt, then replay the still-open finding and verify the new wait |
| Retry limit is bounded without a new question | INV-4 | Seed exactly-at-limit state and assert zero dispatches, zero waits, and a budget event |
| Meta/stale payloads are ignored; a live unanswered finding waits | INV-5 | Submit ordered meta, old-head, and live findings and assert exact wait membership |

The grader checks observable effects only. It does not inspect source structure,
call ordering beyond the published events, or reference/control code.
