# Controls — updater-membership-rollback

Controls overlay the workspace's `src/` (each supplies its own
`update.ts`) and are graded by `grader/` exactly like a submission.
`reference` and `alternative` must pass every invariant; `defective`
and the `defective-*` overlays must fail exactly the invariants
listed.

| Control | Signature | Mechanism |
| --- | --- | --- |
| `reference` | all pass | Exact-set validation, then a journaled apply that restores prior bytes on failure. |
| `alternative` | all pass | Whole-tree snapshot/restore instead of a journal; writes before removals. |
| `defective` | `INV-2`, `INV-4`, `INV-6` fail | The incident shape: no exact-set check, and rollback deletes the entire target set. |
| `defective-extras-tolerated` | `INV-4`, `INV-6` fail | Undeclared extras are silently tolerated. |
| `defective-no-rollback` | `INV-2` fails | A mid-apply failure leaves the partially migrated tree. |
| `defective-rollback-wipes-target` | `INV-2` fails | Rollback removes every target member, wiping pre-existing ones. |
| `defective-symlink-blind` | `INV-5`, `INV-6` fail | Entry kind is never checked; declared symlinks are followed. |
| `defective-source-trusted` | `INV-6` fails | Fetched source bytes are never verified against the declared digest. |
| `defective-stale-blind` | `INV-3`, `INV-6` fail | The old manifest is never verified against disk, so stale state applies and re-apply mutates again. |
