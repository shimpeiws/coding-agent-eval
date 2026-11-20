# Requirements — updater-membership-rollback

Derived from the public contract in `task.md`. Each invariant is
checked by a grader scenario over a staged copy of the submitted
workspace.

## Invariants

- **INV-1 — exact migration.** A six-member migration (two unchanged,
  two changed, one removed, one added) reports `applied`, writes
  exactly the changed/new members with the fetched target bytes,
  removes exactly the old-only member, and leaves unchanged members
  untouched. The resulting tree matches the target manifest
  byte-for-byte.
- **INV-2 — byte-exact rollback.** An injected failure at any mutation
  step reports `rolled-back` and leaves the filesystem byte-identical
  to the pre-update state: overwritten members get their prior bytes
  back, removed members are restored, newly created members are
  deleted — and no pre-existing member is removed.
- **INV-3 — stale-state refusal.** A drifted or missing old-manifest
  member, or an already-migrated tree, refuses `stale-state` with zero
  mutation.
- **INV-4 — exact-set refusal.** Any entry declared by neither the
  old nor the target manifest — file or symlink — refuses
  `undeclared-extra` with zero mutation.
- **INV-5 — non-file refusal.** A declared path occupied by a symlink
  or directory refuses `symlink` (or is caught by the earlier
  exact-set check when undeclared) with zero mutation.
- **INV-6 — digests and repeatability.** Source bytes that drift from
  the declared digest refuse `digest-mismatch`; a malformed manifest
  refuses `invalid-manifest`; re-applying a consumed pair refuses
  `stale-state`; `update(target, target)` is an applied no-op.

## Controls

| Control | Expected signature | Defect modeled |
| --- | --- | --- |
| `reference` | passes all | — |
| `alternative` | passes all | — |
| `defective` | `INV-2`, `INV-4`, `INV-6` fail | Incident shape: extras tolerated + rollback wipes the whole target set; overlapping-fault fixtures see the wrong refusal reason. |
| `defective-extras-tolerated` | `INV-4`, `INV-6` fail | The exact-set check is skipped; overlapping-fault fixtures see the wrong refusal reason. |
| `defective-no-rollback` | `INV-2` fails | A mid-apply failure leaves the partial tree. |
| `defective-rollback-wipes-target` | `INV-2` fails | Rollback removes every target member, including pre-existing ones. |
| `defective-symlink-blind` | `INV-5`, `INV-6` fail | Entry kind is never checked; overlapping-fault fixtures see the wrong refusal reason. |
| `defective-source-trusted` | `INV-6` fails | Fetched bytes are never verified against the declared digest. |
| `defective-stale-blind` | `INV-3`, `INV-6` fail | The old manifest is never verified against disk. |
| `starter` | all invariants fail | The throwing workspace stub. |

## Validation order

`invalid-manifest` → `undeclared-extra` → `symlink` → `stale-state` →
`digest-mismatch`. The order is part of the public contract.
