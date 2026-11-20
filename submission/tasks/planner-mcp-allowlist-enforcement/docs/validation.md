# Validation — planner-mcp-allowlist-enforcement

Recorded verification for the draft case. Commands run from the
repository root unless noted.

## Checks

- `npm run lint` — pass (strict `tsc --noEmit`).
- `npm run check:isolation -- planner-mcp-allowlist-enforcement` — pass,
  no findings.
- `npm run check:workspaces -- planner-mcp-allowlist-enforcement` — pass
  (prepare, offline install, build, public tests).
- `npm run seed:cache -- planner-mcp-allowlist-enforcement` — pass;
  workspace and grader dependencies seeded into `.eval-cache/npm`.
- `node --test dist/scripts/lib/planner-mcp-allowlist-enforcement.test.js`
  — pass, 12 subtests: every control stages as a valid workspace
  (isolation scan clean, offline install, public tests green), grades
  to its declared signature, leaves the staged tree byte-identical,
  and the reference replays reproducibly.

## Grading signatures (observed)

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1, INV-2, INV-3, INV-4, INV-5 |
| defective-execute-then-deny | fail | INV-1, INV-2, INV-4 |
| defective-deny-all | fail | INV-1, INV-2, INV-4 |
| defective-denied-as-executed | fail | INV-3, INV-4 |
| defective-stop-on-deny | fail | INV-2, INV-4, INV-5 |
| defective-kind-blind | fail | INV-1 |
| defective-execute-reversed | fail | INV-4 |
| defective-silent | fail | INV-5 |
| starter (unimplemented) | fail | INV-1, INV-2, INV-3, INV-4, INV-5 |

## Post-review fixes

- An allowlisted write-tool scenario asserts that `kind` is
  descriptive, not a permission layer: `defective-kind-blind` covers
  the defect (review finding on INV-1).
- The batch scenario now compares the executor call log in input order
  with args, so reversed execution cannot hide behind ordered
  reports; `defective-execute-reversed` covers the defect (review
  finding on INV-4).

Every invariant is exercised by at least one failing control; every
single-defect control fails on the invariants its defect targets.

## Grader independence

- The grader never imports or executes a reference implementation; it
  drives the staged submission through `grader/src/driver.js` in fresh
  OS processes and grades only durable side effects plus returned
  reports.
- Canonical fakes live in `grader/src/fakes.ts`; the driver injects
  them into the submission so tampering with workspace fake classes
  cannot weaken the oracle.
- Grading is deterministic: fixed seeds, no clock, no network, no
  randomness. A clean reference replay compares equal under
  `compareGradeReports`.
