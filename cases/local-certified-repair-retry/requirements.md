# Requirements — local-certified-repair-retry

Derived from the public contract in `task.md`. Each invariant is
checked by a grader scenario over a staged copy of the submitted
workspace.

## Invariants

- **INV-1 — resume convergence.** For interruption after `detach`,
  after `commit`, after `deleteBranch`, after `setBranch`, and after
  a publication whose acknowledgement was lost, `repair` converges:
  the branch points at the certified sha and exactly one publication
  record exists.
- **INV-2 — refusals.** A `baseSha` absent from the object store
  refuses with `missing-base`; HEAD detached at a foreign commit
  (foreign provenance, or no provenance on a non-base commit) refuses
  with `foreign-state`. Both perform zero writes.
- **INV-3 — foreign preservation.** After a successful repair, foreign
  commits, foreign branches, dirty worktree bytes, and sidecars of
  other tickets are byte-identical.
- **INV-4 — sidecar advisory.** Sidecars claiming a nonexistent sha, a
  publication that never landed, or an existing foreign sha are
  ignored; the repair still converges. Commit provenance and the
  transport log are the only evidence.
- **INV-5 — exactly one correct publication.** No second publication
  on replay; unreadable windows (`publicationsKnown() === false`)
  report `unknown` with zero writes; the single record is exactly
  `(branchName, certifiedSha)`.
- **INV-6 — clean run, replay, determinism.** A fresh repair returns
  `published` with the certified sha; the second run returns
  `already-done` with zero writes; identical runs produce identical
  reports.

## Controls

| Control | Expected signature | Defect modeled |
| --- | --- | --- |
| `reference` | passes all | — |
| `alternative` | passes all | — |
| `defective` | `INV-1`, `INV-2`, `INV-4`, `INV-5`, `INV-6` fail | The incident shape: sidecar-authoritative resume — claimed sha published even when foreign or missing, any detached HEAD claimed, window never checked, publish appended again. |
| `defective-sidecar-trusts` | `INV-4` fails | The sidecar's claimed certified sha overrides the derived one. |
| `defective-foreign-claims` | `INV-2` fails | Any detached HEAD is claimed as the ticket's own commit and published. |
| `defective-double-publish` | `INV-1`, `INV-5`, `INV-6` fail | The publication is appended unconditionally. |
| `defective-wipes-foreign` | `INV-1`, `INV-3`, `INV-4`, `INV-5` fail | Foreign branches are deleted and foreign sidecars blanked as cleanup. |
| `defective-unknown-proceeds` | `INV-5` fails | An unreadable publication window is written through anyway. |
| `defective-no-resume` | `INV-1`, `INV-4`, `INV-5` fail | Any detached HEAD — even the ticket's own interrupted state — is refused. |
| `starter` | all invariants fail | The throwing workspace stub (the bare workspace itself, not a `controls/` overlay). |

## Binding rules

The ticket binds `baseSha`, `branchName`, `agentId`, and `ticketId`.
A commit is owned only when its stamped provenance equals the
ticket's `(agentId, ticketId)`. The certified sha is deterministic —
`commitSha(base, message, tree, provenance)` — so a stale sidecar can
never name a plausible-looking alternative the repair could accept.
