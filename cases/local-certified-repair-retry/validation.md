# Validation — local-certified-repair-retry

All results below are synthetic, offline checks executed locally. No
model trial, no live repository, and no independent review of the
upstream source repository was performed; provenance is derived
solely from the recorded incident identifiers (`CW-359`, `CW-PR-361`).

## Deterministic regression

`node --test dist/scripts/lib/local-certified-repair-retry.test.js`
— **12/12 subtests pass**.

| Control | Expected | Observed |
| --- | --- | --- |
| `reference` | all invariants pass | pass |
| `alternative` | all invariants pass | pass |
| `defective` | `INV-1`, `INV-2`, `INV-4`, `INV-5`, `INV-6` fail | exact match |
| `defective-sidecar-trusts` | `INV-4` fails | exact match |
| `defective-foreign-claims` | `INV-2` fails | exact match |
| `defective-double-publish` | `INV-1`, `INV-5`, `INV-6` fail | exact match |
| `defective-wipes-foreign` | `INV-1`, `INV-3`, `INV-4`, `INV-5` fail | exact match |
| `defective-unknown-proceeds` | `INV-5` fails | exact match |
| `defective-no-resume` | `INV-1`, `INV-4`, `INV-5` fail | exact match |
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
- `npm run check:workspaces -- local-certified-repair-retry`.
- `npm run check:isolation -- local-certified-repair-retry` — no findings.
- `npm run check:submission` — sharing staging tree clean.
- `npm run seed:cache -- local-certified-repair-retry` — workspace and
  grader dependency caches seeded.
- `npm run prepare:case -- local-certified-repair-retry --out <tmp>` —
  prepared tree contains no `grader/`, `controls/`, `case.json`,
  `provenance.md`, or `review.md` (verified by `find`, zero matches).

## Content digests

- `task.md`: `sha256:0d9c123affcc52fc9f88f9dff2dbb995b35a0c178d5fbd08e79df17dc40115fc`
- `workspace/` tree (excluding `node_modules`, `dist`):
  `sha256:28125b9c94bb8baa2638aa89b9261cf01fddefdc3eb65ad66c03fe65abe14f76`
- `grader/` tree (excluding `node_modules`, `dist`):
  `sha256:f1960c7da4b01a0afcc369cd66e32753b92c740d8a9dcfe31ca220aa78cc4c21`

## Contract note

Ownership is provenance in the commit object, never position or
metadata: the certified sha is fully derived from `(baseSha, message,
tree, provenance)`, so a stale sidecar cannot name a plausible
alternative. The sidecar fixture claiming an *existing* foreign sha is
the sharp case — `setBranch`/`publish` succeed mechanically on it, so
only provenance comparison keeps the repair honest. Distinctness from
`partial-propose-publication-recovery`: that case grades remote
host-side acknowledgement loss; this one grades local worktree
repair-interruption and ownership of interrupted state.
