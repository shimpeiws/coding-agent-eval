# Requirements — approved-issue-patch-resume

Derived from the public contract in `task.md`. Each invariant is
checked by a grader scenario over a staged copy of the submitted
workspace.

## Invariants

- **INV-1 — resume recognition.** With the plan's own `set-body`
  event recorded post-base and the label still present, a restart
  reports `applied`: the body step is `already-done` (no rewrite) and
  the label step is `done`.
- **INV-2 — staleness.** A third-party post-base event — body edit,
  comment, label add, or issue close — reports `stale` with every step
  `unattempted` and zero writes. This holds even when the third-party
  edit made the body identical to the plan's target.
- **INV-3 — reconciliation.** An own post-base event the plan does not
  declare (different body, unplanned label removal, a comment) reports
  `unknown` with every step `unattempted` and zero writes.
- **INV-4 — unknown outcomes.** With `historyComplete: false`, steps
  the recorded events still prove complete keep `already-done`; the
  first unprovable step and everything after it are `unattempted`;
  zero writes. A bare truncation reports every step `unattempted`.
- **INV-5 — preview.** Preview reports the resolution apply would
  produce (`preview`/`stale`) and performs zero writes.
- **INV-6 — apply and replay.** A fresh plan applies both steps in
  order; a second apply reports both `already-done` with zero new
  writes; identical runs produce identical reports.

## Controls

| Control | Expected signature | Defect modeled |
| --- | --- | --- |
| `reference` | passes all | — |
| `alternative` | passes all | — |
| `defective` | all invariants fail | The incident shape: a blind restart — no staleness, reconciliation, or own-effect recognition; every step is written. |
| `defective-stale-blind` | `INV-2`, `INV-5` fail | Third-party actors are never checked, including on preview. |
| `defective-noop-shortcut` | `INV-2` fails | The stale check is skipped when the state already matches — the review-flagged shortcut. |
| `defective-blind-rewrite` | `INV-1`, `INV-6` fail | Own proven effects are still rewritten. |
| `defective-unknown-proceeds` | `INV-4`, `INV-5` fail | Incomplete history is treated as complete; it writes anyway, and preview reports `preview` instead of `unknown`. |
| `defective-preview-writes` | `INV-5` fails | Preview performs the writes it should only report. |
| `defective-any-own` | `INV-3` fails | Own events are never reconciled against the plan's declared steps. |
| `starter` | all invariants fail | The throwing workspace stub (the bare workspace itself, not a `controls/` overlay). |

## Binding rules

`baseRevision` defines the approval's base state; `agentId` defines
which post-base events are the plan's own. Every write is recorded as
an attributed event, which is what makes own-effect recognition
possible on restart.
