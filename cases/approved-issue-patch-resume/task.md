# Task — approved issue patch resume

An approved patch plan applies steps to a tracker issue: set the body
and remove labels. The bug this task guards against is restart
blindness — a resumed run that cannot tell its own earlier effects
apart from third-party changes, so it either redoes completed work or
plows ahead over edits the approval never covered.

Implement `applyPatch` in `src/apply.ts` so
`applyPatch(plan, ports, mode)` obeys the contract below.

## Model

- `PatchPlan` — `{ issueNumber, agentId, baseRevision, steps }`.
  `baseRevision` binds the approval to the issue state it was approved
  against; `agentId` identifies which history events are the plan's
  own. Steps: `set-body` and `remove-label`.
- `IssueState` — `body`, `labels`, `comments`, `closed`, and
  `history`: the attributed mutation log. `historyComplete: false`
  means the tracker cannot enumerate events after the last recorded
  revision — outcomes in that unrecorded window are **unknown**.
- `Tracker` port — `get`, `setBody`, `removeLabel`. Every write
  records a `TrackerEvent` (revision, actor, kind) even when the value
  already matches. A thrown `TrackerWriteError` propagates.

## Resolution contract

1. Load the issue. If it does not exist, the report is `stale`.
2. **Staleness.** Examine every recorded event with
   `revision > baseRevision`:
   - Any event whose `actor` is not `plan.agentId` → the report is
     `stale`. Third-party edits, comments, label changes, or closure
     all stale the approval — **even when the body already matches the
     plan's target**. There are no exceptions.
   - The issue is `closed` → `stale`.
   - An event by `plan.agentId` that does not correspond to a step in
     this plan (different body text, a label the plan does not remove,
     a comment) → the plan's own effects cannot be reconciled:
     the report is `unknown` with every step `unattempted`. A close by
     any actor — including `plan.agentId` — stales the issue under the
     clause above; it is never an `unknown` window.
3. **Unknown.** If `historyComplete` is `false`, events after the last
   recorded revision cannot be enumerated. Steps the recorded events
   still prove complete keep their `already-done` result; the first
   unprovable step and every step after it are `unattempted`, the
   report is `unknown`, and nothing is written. Writing is never safe
   here: an unrecorded write could duplicate or contradict what already
   happened.
4. **Apply (mode `apply`).** Process steps in order:
   - `set-body`: if `issue.body === step.body` and the plan's own
     post-base history contains a matching `set-body` event →
     `already-done`, no write. If it matches and no post-base event
     exists at all → `already-done` (the state was never touched since
     approval). Otherwise write and report `done`.
   - `remove-label`: if the label is absent and the plan's own
     post-base history contains a matching `remove-label` event →
     `already-done`. If absent with no post-base events →
     `already-done`. Otherwise remove it and report `done`.
   - A thrown write propagates; the attempt ends.
   - All steps complete → report `applied`.
5. **Preview (mode `preview`).** Evaluate the same contract but issue
   **zero writes**: steps that would write are reported `done`,
   staleness and unknown are reported exactly as apply would. The
   report status is `preview` when the run would have applied.

`PatchReport.steps` lists one `StepOutcome` per plan step, in order.
On `stale` or `unknown` every step is `unattempted` unless the
contract above says otherwise.

## Repeated application

`applyPatch` is stateless; durability lives in the event log. A second
apply after a complete run sees only its own matching events and
reports every step `already-done` with zero new writes. An
interrupted run (write thrown mid-plan) resumes where it left off:
completed steps are `already-done`, the rest complete.

## Workspace layout

- `src/model.ts` — event, issue, plan, report types and vocabularies.
- `src/ports.ts` — `Tracker` port plus a scriptable `MemoryTracker`.
- `src/apply.ts` — the `applyPatch` entry point (currently throws).
- `test/` — public tests for the model and port implementations.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with
`node --test`.
