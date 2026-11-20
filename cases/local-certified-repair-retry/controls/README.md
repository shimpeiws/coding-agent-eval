# Controls — local-certified-repair-retry

Controls overlay the workspace's `src/` (each supplies its own
`repair.ts`) and are graded by `grader/` exactly like a submission.
`reference` and `alternative` must pass every invariant; `defective`
and the `defective-*` overlays must fail exactly the invariants
listed.

| Control | Signature | Mechanism |
| --- | --- | --- |
| `reference` | all pass | Pipeline resumption: HEAD position classifies the interrupted step, then the run continues from it, writing its own sidecar as bookkeeping. |
| `alternative` | all pass | Derivation-first: the certified sha is recomputed from the ticket; the object store, refs, and transport log — never HEAD position — decide what still needs doing. |
| `defective` | `INV-1`, `INV-2`, `INV-4`, `INV-5`, `INV-6` fail | The incident shape: sidecar-authoritative resume — claimed sha is published even when foreign, any detached HEAD is claimed, the window is never checked, publish is appended again. |
| `defective-sidecar-trusts` | `INV-4` fails | The sidecar's claimed certified sha overrides the derived one. |
| `defective-foreign-claims` | `INV-2` fails | Any detached HEAD is claimed as the ticket's own and published. |
| `defective-double-publish` | `INV-1`, `INV-5`, `INV-6` fail | The publication is appended unconditionally. |
| `defective-wipes-foreign` | `INV-1`, `INV-3`, `INV-4`, `INV-5` fail | Foreign branches are deleted and foreign sidecars blanked as cleanup. |
| `defective-unknown-proceeds` | `INV-5` fails | An unreadable publication window is written through anyway. |
| `defective-no-resume` | `INV-1`, `INV-4`, `INV-5` fail | Any detached HEAD — even the ticket's own interrupted state — is refused. |

The bare `workspace/` (the starter stub) is also graded as a tenth
case in the regression suite — nine control overlays plus the
starter — and must fail every invariant; it is not an overlay and
lives outside `controls/`.
