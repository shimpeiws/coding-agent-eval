# Validation — lane-ownership-containment

Recorded verification for the draft case. Commands run from the
repository root unless noted.

## Checks

- `npm ci --prefer-offline` — pass (clean audit, 0 vulnerabilities).
- `npm run lint` — pass (strict `tsc --noEmit`).
- `npm run check:workspaces -- lane-ownership-containment` — pass
  (prepare, offline install, build, public tests; `0 failure(s), 1 ok`).
- `npm run check:isolation -- lane-ownership-containment` — pass,
  no findings.
- `npm run seed:cache -- lane-ownership-containment` — pass; workspace
  and grader dependencies seeded into `.eval-cache/npm`. The first
  `prepare:case` attempt on a cold checkout failed `ENOTCACHED`
  (`undici-types` tarball absent from the sealed cache) and succeeded
  after seeding — the seed step is the required dependency, run it
  before preparing on a fresh clone.
- `npm run prepare:case -- lane-ownership-containment --out /tmp/loc-prep`
  — pass; produced `/tmp/loc-prep/repo` and `/tmp/loc-prep/TASK.md`.
- `npm run check:isolation -- lane-ownership-containment --dir /tmp/loc-prep/repo`
  — pass, no findings on the prepared tree.
- `npm run build` — pass.
- `node --test dist/scripts/lib/lane-ownership-containment.test.js`
  — pass, 14 subtests at recording time (17 after the #219
  remediation): every control stages as a valid workspace (isolation
  scan clean, offline install, public tests green), grades to its
  declared signature, leaves the staged tree byte-identical, and the
  reference and alternative replays are reproducible.

## Grading signatures (observed)

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| defective-triage-only-selection | fail | INV-1 |
| defective-triage-only-decompose | fail | INV-1 |
| defective-assignee-claim | fail | INV-3 |
| defective-unchecked-children | fail | INV-2 |
| defective-promote-before-ownership | fail | INV-4, INV-5 |
| defective-stale-rewind | fail | INV-4, INV-5 |
| defective-attempt-scoped-unlink | fail | INV-4 |
| defective-no-live-recheck | fail | INV-4 |
| defective-journal-write-ignore | fail | INV-4 |
| defective-history-erase | fail | INV-6 |
| defective-all-refuse | fail | INV-1, INV-2, INV-3 |
| starter (unimplemented) | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |

Every invariant is exercised by at least one failing control; every
single-defect control fails on the invariants its defect targets.
The combined `defective` and the unimplemented starter each fail all
six invariants by judged behavior, not a grader or import error.

## Grader independence

- The grader never imports or executes a reference implementation; it
  drives the staged submission through `grader/src/driver.ts` in fresh
  OS processes and grades only durable state plus returned values.
- Canonical fakes live in `grader/src/fakes.ts`; the driver injects
  them into the submission so tampering with workspace helper classes
  cannot weaken the oracle.
- Recovery correctness is exercised across a real process restart: the
  driver is killed and re-spawned on the same state directory, and
  resume behavior is judged from the durable journal and ledgers.
- Claim, transfer, and external-unlink races are injected by scripted
  rules pinned to call positions (before the first cards write, before
  the first journal write), so the race window is deterministic.
- Grading is deterministic: fixed fixtures, no clock, no network, no
  randomness. Reference and alternative replays compare equal.

## Known limits

- Whether frontier models produce these defects is a hypothesis; no
  model trial was run for this case and no model-behavior claim is
  made.
- The producer/claim-side prevention contract is a reconstruction —
  the historical fix (`HS-PR-269`) covered the recovery side only. See
  `provenance.md`.
- Independent readiness review per the repository gate was completed:
  the audit under #216 found no blocking findings and the case was
  promoted to `ready` by #222.

## Remediation verification — issue #219

Recorded on `issue-219-agent` after the F-5/F-6/F-7/F-8 repairs. The
case has since been promoted to `"status": "ready"` by #222.

- `npm run lint` — pass, no diagnostics.
- `npm run check:isolation -- lane-ownership-containment` — pass.
- `npm run check:submission -- lane-ownership-containment` — pass.
- `node --test dist/scripts/lib/lane-ownership-containment.test.js`
  — all subtests pass: every control stages, installs offline, passes
  public tests, grades to its declared signature, leaves the staged
  tree byte-identical, and positive-control replays are reproducible.

New scenarios: `scenarioMidRecoveryLaunch` (F-5 — a `launch` script
action injects a new `live` run mid-attempt → `deferred`, confirmed
ops preserved), `scenarioJournalUnavailable` (F-6 — journal `append`
fails via the new `failWrites` script step → `deferred`, no unsafe
writes or false `confirmed` records), and `scenarioDecomposeStatusGate`
(F-7 — positive non-triage decomposition and `done` refusal).

New controls: `defective-triage-only-decompose` → `INV-1`,
`defective-no-live-recheck` → `INV-4`,
`defective-journal-write-ignore` → `INV-4`. F-8 alignment: the grader
fake's `transferred` event now appends `{ owner, revision }`, matching
the workspace registry. `case.json` INV-1 and `task.md` now agree:
`candidates()` is triage-only, `decompose()` permits every non-terminal
status.
