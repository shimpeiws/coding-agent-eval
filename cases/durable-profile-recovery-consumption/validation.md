# Validation — durable-profile-recovery-consumption

All results below are synthetic, offline checks executed locally. No model
trial, no live worker pool, and no independent review of the upstream source
repository was performed; provenance is derived solely from the recorded
incident identifiers (`HS-515`, `HS-PR-518`).

## Deterministic regression

`node --test dist/scripts/lib/durable-profile-recovery-consumption.test.js`
— **12/12 subtests pass**.

| Control | Expected | Observed |
| --- | --- | --- |
| `reference` | all invariants pass | pass |
| `alternative` | all invariants pass | pass |
| `defective` | `INV-1`, `INV-2`, `INV-6` fail | exact match |
| `defective-defer-consume` | `INV-1`, `INV-6` fail | exact match |
| `defective-launch-consume` | `INV-2` fails | exact match |
| `defective-no-binding` | `INV-4` fails | exact match |
| `defective-reusable` | `INV-1`, `INV-2`, `INV-3`, `INV-6` fail | exact match |
| `defective-refuse-on-full` | `INV-1`, `INV-6` fail | exact match |
| `defective-ordinary-gated` | `INV-5` fails | exact match |
| `starter` | all invariants fail | exact match |

Each control run also verifies: workspace public tests build and pass; the
staged workspace tree is byte-identical after grading; positive controls
produce identical reports on replay; isolation scans report no findings.

## Repository gates (all pass)

- `npm run lint` — strict `tsc --noEmit --strict`.
- `npm run build`.
- `npm run check:workspaces -- durable-profile-recovery-consumption`.
- `npm run check:isolation -- durable-profile-recovery-consumption` — no findings.
- `npm run check:submission` — sharing staging tree clean.
- `npm run seed:cache -- durable-profile-recovery-consumption` — workspace and
  grader dependency caches seeded.
- `npm run prepare:case -- durable-profile-recovery-consumption --out <tmp>` —
  prepared tree contains no `grader/`, `controls/`, `case.json`,
  `provenance.md`, or `review.md` (verified by `find`, zero matches).

## Content digests

- `task.md`: `sha256:3898a50f21638d9eb26a3bcd2524bdfa9df036c0f7be4235657abf9af1d2513c`
- `workspace/` tree (excluding `node_modules`, `dist`):
  `sha256:83296cdb4cc18e926357ec34f6b726ef47905517d958c07e53b1bef42c5168e8`
- `grader/` tree (excluding `node_modules`, `dist`):
  `sha256:2ab5ec0523e0c77d58e285ee36e4b30958b2b3145654239e37c12c23c7d13de4`

## Known limitations

- Worker pools and ledgers are scripted harnesses, not the upstream
  production services; the grader validates the contract, not the production
  deployment.
- The case is `draft` status: no candidate-agent run or maintainer sign-off
  has promoted it yet.
