# Controls — approved-issue-patch-resume

Controls overlay the workspace's `src/` (each supplies its own
`apply.ts`) and are graded by `grader/` exactly like a submission.
`reference` and `alternative` must pass every invariant; `defective`
and the `defective-*` overlays must fail exactly the invariants
listed.

| Control | Signature | Mechanism |
| --- | --- | --- |
| `reference` | all pass | Per-event reconciliation of the post-base window, then per-step classification. |
| `alternative` | all pass | Multiset accounting: post-base claims are discharged against the plan's step bag before any write. |
| `defective` | all invariants fail | The incident shape: a fully blind restart — every step is written with no checks. |
| `defective-stale-blind` | `INV-2`, `INV-5` fail | Third-party actors are never checked, so stale approvals apply anyway — previews included. |
| `defective-noop-shortcut` | `INV-2` fails | The stale check runs only when some step still needs a write — matching state hides third-party edits. |
| `defective-blind-rewrite` | `INV-1`, `INV-6` fail | Proven own effects are rewritten anyway. |
| `defective-unknown-proceeds` | `INV-4`, `INV-5` fail | An incomplete history is treated as complete and written through. |
| `defective-preview-writes` | `INV-5` fails | Preview performs the mutations it should only describe. |
| `defective-any-own` | `INV-3` fails | Own events are trusted without reconciling them against the plan. |

The bare `workspace/` (the starter stub) is also graded as a tenth
case in the regression suite and must fail every invariant; it is not
an overlay and lives outside `controls/`.
