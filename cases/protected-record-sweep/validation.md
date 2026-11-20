# Validation — protected-record-sweep

Deterministic, offline validation for the draft. Commands run from the
repository root on Node 24.

| Check | Command | Result |
| --- | --- | --- |
| Workspace install/build/test | `npm ci && npm test` in `cases/protected-record-sweep/workspace` | pass — starter smoke tests green (implementation still throwing) |
| Control grading | `node --test dist/scripts/lib/protected-record-sweep.test.js` (after `npm run build`) | pass — 10/10 subtests: reference and alternative pass, starter and `defective` fail INV-1..6, each targeted defect matches its pinned signature, reference replay reproducible, grading leaves source digests intact |
| Isolation scan | `npm run check:isolation -- protected-record-sweep` | pass — no findings |
| Workspace integrity | `npm run check:workspaces -- protected-record-sweep` | pass — install, build and public tests ok |
| Root lint | `npm run lint` | pass |

Expected control signatures are pinned in
`scripts/lib/protected-record-sweep.test.ts` and `controls/README.md`:
reference and alternative pass all six invariants; the starter fails all
six; each targeted defect fails only its intended invariants.

No agent trials, live runs or frontier measurements were performed. The
case stays `draft` until the independent author review required by #128.
