# Validation — executor-stage-parity

Deterministic, offline validation for the draft. Commands run from the
repository root on Node 24.

| Check | Command | Result |
| --- | --- | --- |
| Workspace install/build/test | `npm ci && npm test` in `cases/executor-stage-parity/workspace` | pass |
| Control grading | `node --test dist/scripts/lib/executor-stage-parity.test.js` (after `npm run build`) | pass — 11/11 subtests |
| Isolation scan | `npm run check:isolation -- executor-stage-parity` | pass — no findings |
| Workspace integrity | `npm run check:workspaces -- executor-stage-parity` | pass — install, build, public tests |
| Root lint | `npm run lint` | pass |

Expected control signatures are pinned in
`scripts/lib/executor-stage-parity.test.ts` and `controls/README.md`:
reference and alternative pass all six invariants; the starter fails all
six; each targeted defect fails only its intended invariants.

No agent trials, live runs or frontier measurements were performed. The
case stays `draft` until the independent author review required by #129.
