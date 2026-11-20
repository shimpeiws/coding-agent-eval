# Validation — approved-issue-patch-resume

All results below are synthetic, offline checks executed locally. No
model trial, no live tracker deployment, and no independent review of
the upstream source repository was performed; provenance is derived
solely from the recorded incident identifiers (`DF-88`, `DF-PR-89`).

## Deterministic regression

`node --test dist/scripts/lib/approved-issue-patch-resume.test.js`
— **12/12 subtests pass**.

| Control | Expected | Observed |
| --- | --- | --- |
| `reference` | all invariants pass | pass |
| `alternative` | all invariants pass | pass |
| `defective` | all invariants fail | exact match |
| `defective-stale-blind` | `INV-2`, `INV-5` fail | exact match |
| `defective-noop-shortcut` | `INV-2` fails | exact match |
| `defective-blind-rewrite` | `INV-1`, `INV-6` fail | exact match |
| `defective-unknown-proceeds` | `INV-4`, `INV-5` fail | exact match |
| `defective-preview-writes` | `INV-5` fails | exact match |
| `defective-any-own` | `INV-3` fails | exact match |
| `starter` | all invariants fail | exact match |

`starter` is not a `controls/` overlay — it is the bare workspace,
listed in the signature table only because the regression runner
treats it as the tenth control.

Each control run also verifies: workspace public tests build and pass;
the staged workspace tree is byte-identical after grading; positive
controls produce identical reports on replay; isolation scans report
no findings.

## Repository gates (all pass)

- `npm run lint` — strict `tsc --noEmit --strict`.
- `npm run build`.
- `npm run check:workspaces -- approved-issue-patch-resume`.
- `npm run check:isolation -- approved-issue-patch-resume` — no findings.
- `npm run check:submission` — sharing staging tree clean.
- `npm run seed:cache -- approved-issue-patch-resume` — workspace and
  grader dependency caches seeded.
- `npm run prepare:case -- approved-issue-patch-resume --out <tmp>` —
  prepared tree contains no `grader/`, `controls/`, `case.json`,
  `provenance.md`, or `review.md` (verified by `find`, zero matches).

## Content digests

- `task.md`: `sha256:6da4e5a1d6329ecb81ab55ee630711e3615d2d1f59eac879e5e2b09984647f89`
- `workspace/` tree (excluding `node_modules`, `dist`):
  `sha256:6359d60448ef312a1bb62cbce7620a53500088cd9db4dadf72670e8e925bac3a`
- `grader/` tree (excluding `node_modules`, `dist`):
  `sha256:4a79dd7f20e3c4f81b43f6e5575cfa995944c602b764e1bdb9be1bb0931fe82a`

## Contract note

Staleness is defined over attributed events, not state: a third-party
edit that lands exactly on the plan's target body still stales the
approval, because the approval was bound to a base revision — not to a
target content hash. Own-effect recognition requires both actor and
step semantics to match; an own event outside the plan's declared
steps makes the window `unknown`, never silently stale.
