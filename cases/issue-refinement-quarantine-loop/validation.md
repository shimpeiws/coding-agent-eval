# Validation: issue-refinement-quarantine-loop

All commands run on the implementation branch `issue-107-agent` against the
authored tree, when the case status was `draft`. This record is authoring
verification, not the readiness review. The independent review (see
`review.md` and `review-results.json`) later promoted the case to `ready`
and repaired the grader; the control signature table below reflects the
current, attribution-corrected signatures. No model trial ran; no
difficulty is claimed.

## Required checks

| Check | Command | Observed | Result |
| --- | --- | --- | --- |
| lint | `npm run lint` | `tsc --noEmit --strict` clean | pass |
| case regression | `node --test dist/scripts/lib/issue-refinement-quarantine-loop.test.js` | 13/13 subtests | pass |
| isolation (source) | `npm run check:isolation -- issue-refinement-quarantine-loop` | `isolation ok` | pass |
| prepared isolation | `npm run prepare:case -- issue-refinement-quarantine-loop --out <dir>` then `check-isolation --dir <dir>/repo` | `isolation ok`; repo holds only `refine/`, `tests/`, `scripts/`, `README.md`, `package.json`, `package-lock.json` | pass |
| public tests | `npm run test:public -- issue-refinement-quarantine-loop --dir <dir>/repo` | 15 unittest tests, all pass on the starter | pass |
| starter judged failure | regression subtest `starter` | outcome `fail`, exactly INV-1..INV-5 — never import/grader error | pass |
| control signatures | regression subtests | see below | pass |
| clean replay | regression subtest `reference` replay | `compareGradeReports` → `reproducible` | pass |
| workspace unchanged | `treeDigest(stage)` before/after grading | identical for every control | pass |
| demo | `PYTHONPATH=. python3 scripts/demo_repro.py` | starter prints `LOOP REPRODUCED`; staged `reference`/`alternative` print `LOOP BROKEN` | pass |

## Control outcomes (empirical, pinned by the regression test)

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| `reference` | pass | — |
| `alternative` | pass | — |
| `defensible` | pass | — |
| `reference-directory` | pass | — |
| `defective` (= pristine starter) | fail | INV-1, INV-2, INV-3, INV-4, INV-5 |
| `defective-always-flag` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-7 |
| `defective-never-flag` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| `defective-quote-only-accept` | fail | INV-1, INV-5 |
| `defective-notification-dedupe` | fail | INV-7 |
| `defective-auto-renew` | fail | INV-3, INV-4 |
| `defective-permanent-suppression` | fail | INV-3, INV-4, INV-6 |
| `defective-lost-resolution` | fail | INV-2, INV-3, INV-4 |

The defective signature reproduces the incident: the unfixed slice flags,
ignores dismissal, and re-flags — failing every resolution-lifecycle
invariant while the retained protections (INV-6, INV-7) hold.

## Pre-PR review round 1: INV-4 hardening

Two review findings on the new INV-4 checks were real; both were reproduced
with the regression fixture before the grader changed.

- `pipeline-written label is not a human-applied label` hard-failed when a
  submission refused a judge-directed `spec:ambiguous` write after a
  dismissal. R3 permits that refusal, so the precondition is now conditional:
  when no pipeline write is observed (and the label is absent) the provenance
  rule is vacuous and the check passes. When a write is observed, the
  original anti-misattribution assertions still run.
- `second dismissal appends a timestamped history entry` pinned the reference
  event name (`dismissed`) and key (`issue`). It now accepts a clock-stamped
  entry that binds the issue without rewriting the existing history prefix,
  matching task.md requirement 4, which pins timestamps and append-only
  history but not the exact key vocabulary.

The new `defensible` control embodied both choices at the time (it refused
post-dismissal quarantine writes and recorded `dismissal` / `issue_number`).
Before the grader fix it failed INV-4 at `pipeline-written label...` and then
at `second dismissal...`; after the fix it passes. Existing defective control
signatures below are unchanged.

## Pre-PR review round 2: shadow-review hardening

Three advisory shadow-review findings were reproduced and addressed without
weakening the contract checks:

- `pipeline-written label is not a human-applied label` now also asserts that
  a refused pipeline label write leaves the confirmation unconsumed: a later
  human-applied label must complete the renewal. This closes the gap where a
  submission could silently spend the confirmation without a human label.
- `confirmation binds the earliest pending proposal` now verifies the later
  proposal stays pending by completing it with a fresh confirmation plus a
  human label, rejecting an implementation that renews every pending proposal
  on one confirmation.
- `second dismissal appends a timestamped history entry` still accepts
  synonym dismissal vocabulary, but requires the entry to identify a
  dismissal transition (not merely mention the issue number and clock), so an
  unrelated per-cycle record cannot satisfy it.

The head branch was merged with main while this review ran. Main added the
`RF-7 lifecycle history and scan records preserve observed transitions` check
and the malformed resolution-store probe. `defensible` was updated to emit
the pinned observable lifecycle vocabulary and to validate its journal
records fail-closed; its refusal of post-dismissal quarantine writes is
unchanged. The control regression passes 13/13.

## Pre-PR review round 3: defensible control hardening

Two further advisory shadow-review findings targeted the `defensible`
control itself; both were fixed without changing any defect signature:

- `defensible/refine/journal.py` validated only the shared `event`, `at`, and
  `issue` keys at load, so a syntactically valid `mark`, `dismissed`,
  `proposal`, `renewed`, or `confirm` event missing its own payload fields
  passed load and raised `KeyError` during replay. Load now type-checks the
  per-event required fields (including the fallback labels) and raises
  `StateCorrupt` before any write, matching the documented fail-closed
  behavior and the `alternative` journal.
- `defensible/refine/pipeline.py` filtered only `spec:ambiguous` from a
  judge-directed label action after a dismissal, so the `needs-human`
  fallback (also in the quarantine write set) could still be written. The
  refusal now removes every label in `QUARANTINE_WRITE_SET`; non-quarantine
  labels keep their retained behavior.

The control regression still reports `defensible` as passing every invariant
(13/13), and defective signatures are unchanged.


## Harness compatibility decision (npm/Python)

The repository harness is npm-shaped (`publicTestCmd`, `check:workspaces`,
offline install). The case keeps that shape with a zero-dependency
`package.json` whose `npm test` dispatches `python3 -m unittest`, plus a
committed `package-lock.json`. The grader uses the same npm shim to spawn
`python3 driver.py`. No new tooling mode was added. Runtime controller code
is Python ≥ 3.11 standard library only.

## Grader independence

The grader never imports or executes the reference or alternative
implementations. Each cycle runs the submission's `run_cycle` in a fresh
subprocess (`grader/cycle_runner.py`) against the grader's own protocol
fakes (`grader/env_fakes.py`) with serialized tracker/judge/clock inputs, so
durable resolution is observable only through the pipeline-owned
`state_dir` — per-process memory cannot carry it, which is what
`defective-lost-resolution` proves.

## Recorded identities

| Artifact | Identity |
| --- | --- |
| case | `issue-refinement-quarantine-loop` / `HS-502` / Mode A / `draft` at authoring; `ready` after the independent review |
| public test cmd | `npm test` → `python3 -m unittest discover -s tests -p 'test_*.py' -v` |
| grader cmd | `npm test` → `python3 driver.py` |
| runtime | Python ≥ 3.11 standard library; zero npm dependencies |

## Remaining review work at authoring time (since completed)

- Independent readiness review (like #97/#98) — done; see `review.md` and
  `review-results.json`. The case is `ready`.
- Human confirmation of the five pinned policy choices against the incident
  record — approved in #107; they remain documented case decisions, not
  verified upstream rules.
- Any future model trial must come from a separately frozen plan (#84
  pattern); none is implied by this case existing.

## Independent review update

The authoring results above are historical. See review.md and
review-results.json for the independent review, repaired grader, changed
control signatures, final identities and readiness decision. The five policies
were approved in #107. No model experiment has been run.

## Follow-up contract tightening

Dated settled sections now include their heading: an `unresolved_decision`
finding that cites the dated heading plus open text is rejected and escalated.
Close verification now also covers an existing-but-open duplicate target and
asserts the nonexistent-target issue stays open. Wrong-shape resolution state
is explicitly fail-closed in `task.md` and covered by a grader scenario that
writes a record shape invalid for the discovered layout; it must report
`state-corrupt`, emit no tracker writes, and leave the existing ledger,
history, scan and resolution documents unchanged rather than raise
`TypeError`/`KeyError`. Internal resolution record fields stay free, so the
grader does not probe missing application-specific keys, and the probe chooses
a non-object record for maps, per-issue files and journals alike so a
directory layout is not misread as valid.

The reference and alternative stores already validate the loaded resolution
shape; the new grader checks exercise them directly. The added
`reference-directory` passing control stores one `resolutions/<issue>.json`
record per issue and pins that the wrong-shape probe is layout-independent.
No defective-control signature changed: the control outcomes and
failed-invariant lists in the tables above remain exact.
