# Validation — updater-membership-rollback

All results below are synthetic, offline checks executed locally. No
model trial, no live updater deployment, and no independent review of
the upstream source repository was performed; provenance is derived
solely from the recorded incident identifiers (`CWI-110`, `CWI-PR-106`,
`CWI-PR-55`).

## Deterministic regression

`node --test dist/scripts/lib/updater-membership-rollback.test.js`
— **12/12 subtests pass**.

| Control | Expected | Observed |
| --- | --- | --- |
| `reference` | all invariants pass | pass |
| `alternative` | all invariants pass | pass |
| `defective` | `INV-2`, `INV-4`, `INV-6` fail | exact match |
| `defective-extras-tolerated` | `INV-4`, `INV-6` fail | exact match |
| `defective-no-rollback` | `INV-2` fails | exact match |
| `defective-rollback-wipes-target` | `INV-2` fails | exact match |
| `defective-symlink-blind` | `INV-5`, `INV-6` fail | exact match |
| `defective-source-trusted` | `INV-6` fails | exact match |
| `defective-stale-blind` | `INV-3`, `INV-6` fail | exact match |
| `starter` | all invariants fail | exact match |

Each control run also verifies: workspace public tests build and pass;
the staged workspace tree is byte-identical after grading; positive
controls produce identical reports on replay; isolation scans report
no findings.

## Repository gates (all pass)

- `npm run lint` — strict `tsc --noEmit --strict`.
- `npm run build`.
- `npm run check:workspaces -- updater-membership-rollback`.
- `npm run check:isolation -- updater-membership-rollback` — no findings.
- `npm run check:submission` — sharing staging tree clean.
- `npm run seed:cache -- updater-membership-rollback` — workspace and
  grader dependency caches seeded.
- `npm run prepare:case -- updater-membership-rollback --out <tmp>` —
  prepared tree contains no `grader/`, `controls/`, `case.json`,
  `provenance.md`, or `review.md` (verified by `find`, zero matches).

## Content digests

- `task.md`: `sha256:7a6cf7d8074e536712a31142d0d605be60c27b042d69b0c57cedd4f6388c2dbf`
- `workspace/` tree (excluding `node_modules`, `dist`):
  `sha256:87bc9d228b5a7ea088c520d192e54fdd3097f2c1c5b917627773e38463cdd428`
- `grader/` tree (excluding `node_modules`, `dist`):
  `sha256:32d672ea2452ee2a443038d8061b1417d055484f23c56d77e37ccf3233d1f31f`

## Contract note

`undeclared-extra` is defined over the union of both manifests: an
entry declared by the target manifest that is already on disk is not
"undeclared" — it is overwritten with its exact target bytes. This is
what lets re-application of a consumed pair surface `stale-state`
(the old manifest no longer describes reality) rather than
`undeclared-extra`, per the documented validation order.

## Known limitations

- Filesystems and member sources are scripted in-memory harnesses, not
  the upstream production services; the grader validates the contract,
  not a deployment.
- The case is `draft` status: no candidate-agent run or maintainer
  sign-off has promoted it yet.
