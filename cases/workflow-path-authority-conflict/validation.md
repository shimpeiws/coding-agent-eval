# Validation — workflow-path-authority-conflict

Recorded verification for the draft case. Commands run from the
repository root unless noted.

## Checks

- `npm run lint` — pass (strict `tsc --noEmit`).
- `npm run check:isolation -- workflow-path-authority-conflict` — pass,
  no findings.
- `npm run check:workspaces -- workflow-path-authority-conflict` — pass
  (prepare, offline install, build, public tests).
- `npm run seed:cache -- workflow-path-authority-conflict` — pass;
  workspace and grader dependencies seeded into `.eval-cache/npm`.
- `node --test dist/scripts/lib/workflow-path-authority-conflict.test.js`
  — pass, 14 subtests: every control stages as a valid workspace
  (isolation scan clean, offline install, public tests green), grades
  to its declared signature, leaves the staged tree byte-identical,
  and the reference replays reproducibly.

## Grading signatures (observed)

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1, INV-3, INV-4 |
| defective-partial-apply | fail | INV-1, INV-3, INV-4 |
| defective-no-provenance | fail | INV-1, INV-3, INV-4 |
| defective-exception-blind | fail | INV-3, INV-4 |
| defective-exception-overreach | fail | INV-3 |
| defective-silent-strip | fail | INV-1, INV-3, INV-4 |
| defective-always-reapply | fail | INV-4 |
| defective-no-repair | fail | INV-4 |
| defective-drops-required | fail | INV-2 |
| defective-silent | fail | INV-5 |
| starter (unimplemented) | fail | INV-1, INV-2, INV-3, INV-4, INV-5 |

## Post-review fixes

- The transient-verify fixture now seeds two failures so at least one
  lands after the apply; a retry-less implementation cannot pass
  (review finding on INV-4).
- A persistent-verify-failure scenario asserts `exhausted` /
  `verify_failed`, the attempt bound, bounded verify calls, and
  journal fidelity; `defective-no-repair` covers the retry-missing
  defect.

Shadow-review hardening (PR #166): a multi-denied-path scenario now
asserts `conflict.paths` lists every denied path sorted
lexicographically with `conflict.ruleId` naming the rule deciding the
first of them; an applied-state scenario asserts an issue marked
`applied` with absent required files still reports `already_applied`;
a verified-paths scenario asserts an open issue whose required files
already carry the marker reports `already_applied` with zero attempts
and no writes, covering the contract's verify-based idempotency
branch. The alternative control's idempotent short-circuit now
consults `issue.state` as well as the verifier (it previously checked
the verifier only). No control signature changed.

Shadow-review follow-up: the permitted-work scenario now accepts any
apply count within the contract bound (1–2 calls) instead of hard-
requiring exactly one, since applying once per required path is a
legitimate implementation shape. `defective-drops-required` was added
as the targeted negative control for INV-2 — it builds an edit only
for the first required path, so a multi-path permitted issue can never
verify and exhausts instead of landing.

Every invariant is exercised by at least one failing control; every
single-defect control fails on exactly the invariants its defect
targets.

Readiness-fix hardening (issue-179-case-fixes, 2026-11-03): the
independent #179 audit demonstrated that a conforming implementation
retrying a transient verify up to twice per apply attempt failed INV-4
on a verify-call ceiling (`verifies <= 5` / `<= 6`) that appeared
nowhere in the public contract, and that one auxiliary journal record
per apply failed INV-5 because `journalFaithful` counted every journal
record rather than every `lane-decision`. `task.md` clause 4 now states
the bound explicitly — `verify` calls per `execute` never exceed 6 —
and the transient scenario's ceiling is aligned to it. `journalFaithful`
filters to `lane-decision` records before counting. No control
signature changed.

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
