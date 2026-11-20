# Independent readiness review — 2026-11-04

Independent audit under #241 of the case delivered by #232 and merged
on `main` at `72deee5`. Reviewer: a Devin audit worker running against
the merged tree in a fresh worktree (`issue-241-agent`), independent
of the implementation run. This document records the materials
examined, the independently derived contract, the findings, the fixes
applied and re-verified, and the audit decision. It is not a model
trial and makes no claim about model behavior. The case stays
`"status": "draft"`; readiness promotion is the human gate in
Stage 3 of #241.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `workspace/` (model, ports, throwing `update.ts` starter, public
  tests)
- `grader/src/index.ts` (scenarios for INV-1..INV-6)
- `controls/` reference, alternative, combined `defective`, and six
  single-defect overlays (`extras-tolerated`, `no-rollback`,
  `rollback-wipes-target`, `symlink-blind`, `source-trusted`,
  `stale-blind`)
- `scripts/lib/updater-membership-rollback.test.ts`

## Derived contract (agent-visible only)

Derived from `task.md` and the workspace sources before reading the
grader: `update(old, target)` migrates a filesystem between manifests
— both manifests must be well-formed (relative non-empty paths, no
dot segments, `sha256:` digests, no duplicate paths); membership is
exact — undeclared extras refuse, non-file declared members refuse,
absent members are represented as absent not zero-length; stale old
members refuse; source bytes must match declared digests; a mid-apply
failure rolls the tree back to the exact prior state (`rolled-back`);
the operation is idempotent and replayable; port exceptions
propagate — they are never converted into a refusal report.

## Findings and resolution

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| F-1 | major | Malformed-manifest coverage was asymmetric: the target manifest had a full bad-case battery while the old manifest had only a path-escape fixture. | `scenarioValidation` now loops the same malformed battery (path escape, absolute path, empty path, dot segment, malformed digest, duplicate path) against the old manifest. |
| F-2 | major | Port exception propagation (`fs.scan`, `fs.kind`, `source.fetch`) was untested — a submission could swallow port throws into refusal reports. | A propagation probe was added to `scenarioDigestAndReplay`. Each probe judges only when the port is actually invoked (which ports a correct implementation calls on a given path is its own choice — the alternative never calls `fs.kind` outside its restore path). |
| F-3 | minor | `requirements.md`/`validation.md`/`controls/README.md` understated real signatures: `defective` also fails INV-6, `extras-tolerated` INV-6, `symlink-blind` INV-6. | Documentation synchronized to the measured signatures. |
| F-4 | minor | `docs/validation.md` did not note that the alternative also replays reproducibly. | Amended — both reference and alternative replay `reproducible`. |

## Control signatures (executed post-fix)

`node --test dist/scripts/lib/updater-membership-rollback.test.js` —
12/12 subtests pass after the fixes; signatures as documented:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-2, INV-4, INV-6 |
| defective-extras-tolerated | fail | INV-4, INV-6 |
| defective-no-rollback | fail | INV-2 |
| defective-rollback-wipes-target | fail | INV-2 |
| defective-symlink-blind | fail | INV-5, INV-6 |
| defective-source-trusted | fail | INV-6 |
| defective-stale-blind | fail | INV-3, INV-6 |
| starter | fail | INV-1..INV-6 |

`npm run check:isolation -- updater-membership-rollback` — no
findings. Reference and alternative grading replays `reproducible`.

## Uncovered contract surface

- Symlink targets and non-file kinds other than the declared-entry
  refusal path (e.g. extras that are symlinks are covered via
  `undeclared-extra`; symlink *targets* are not graded).
- Manifest fields beyond `members` (unknown extra keys) are not
  pinned.
- Concurrent `update` calls on one filesystem are out of scope.

## Novelty / provenance

Incident basis CWI-110 / CWI-PR-106 plus the updater recovery PR
CWI-PR-55. Closest neighbors (`machine-artifact-fidelity`,
`partial-propose-publication-recovery`) concern artifact fidelity or
outbox recovery, not exact membership sets with byte-exact rollback.

## Decision

**CHANGES_REQUIRED → resolved.** All four findings were fixed in this
worktree and re-verified (regression table 12/12, isolation clean).
Recommended for promotion to `ready` at the Stage 3 human gate.
