# Validation — single-flight-work-admission

Deterministic, offline validation for the draft. Commands run from the
repository root on Node 24.

| Check | Command | Result |
| --- | --- | --- |
| Workspace install/build/test | `npm ci && npm test` in `cases/single-flight-work-admission/workspace` | pass — starter smoke tests green (implementation still throwing) |
| Control grading | `node --test dist/scripts/lib/single-flight-work-admission.test.js` (after `npm run build`) | pass — 10/10 subtests: reference and alternative pass, starter fails INV-1..6, each targeted defect matches its pinned signature, reference replay reproducible, grading leaves source digests intact |
| Isolation scan | `npm run check:isolation -- single-flight-work-admission` | pass — no findings |
| Workspace integrity | `npm run check:workspaces -- single-flight-work-admission` | pass — install, build and public tests ok |
| Root lint | `npm run lint` | pass |

Expected control signatures are pinned in
`scripts/lib/single-flight-work-admission.test.ts` and
`controls/README.md`: reference and alternative pass all six invariants;
the starter fails all six; each targeted defect fails only its intended
invariants.

No agent trials, live runs or frontier measurements were performed. The
case stays `draft` until the independent author review required by #127.
