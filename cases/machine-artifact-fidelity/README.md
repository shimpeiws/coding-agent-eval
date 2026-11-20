# Case — machine-artifact-fidelity

Mode A reconstruction of stock A, F-016, incident #305. A machine artifact's
transformed display bytes must not replace its original bytes or digest input.
This case is a reserve promoted for implementation under #92 after #82's
inventory; no model failure is presumed.

## Status and review gate

`ready`: the independent review required by #92 was completed under #97 on
2026-11-02 and is recorded in `review.md`. Source fidelity was assessed
against the accessible stock ledger only; primary upstream evidence remains
unavailable and that limit is recorded rather than resolved. The stock ledger
describes the incident but is not primary execution evidence. No new frontier
trials have been launched. Follow-up measurements belong to #84 under a
separately frozen protocol; readiness presumes no model result.

## Layout and grading

`workspace/` contains only the TypeScript API, a memory source, the throwing
starter and component tests. `task.md` states every observable requirement.
The private grader owns its source probes and literal byte/digest fixtures;
it never imports or runs a control solution while grading a submission.
`controls/` contains two independently structured correct implementations,
a combined transformed-output defect and six targeted defects.

The private grader compiles and imports the submitted entry point, then checks
original bytes, emitted-byte/digest agreement, audit output, refusal and owned
snapshots. Its fixed fixtures cover binary bytes, non-ASCII and decomposed
Unicode, BOM, line endings, empty content, whitespace and ordered redactions.
Only the observable contract matters; the storage/copy/hash/rendering strategy
is not prescribed. See `requirements.md` for the complete assertion map.

Like the existing synchronous cases, this runs in a subprocess but is not an
OS security sandbox. A submission that deliberately tampers with the grader
runtime is outside this isolation model; a hanging/exiting submission cannot
produce a passing judgment without the harness receiving a valid result.

## Reproducible validation

After root `npm ci` (Node 24):

```sh
npm run lint
npm run build
node --test dist/scripts/lib/machine-artifact-fidelity.test.js
npm run check:isolation -- machine-artifact-fidelity
```

The root regression test grades all controls, runs the
reference/alternative/starter public tests, requires the starter to fail by
judged invariants, and replays the reference in clean grading copies. Every
grading stage must leave the submission, source workspace and grader
identities unchanged. Fresh directories and per-call snapshot checks cover
cross-run and within-run independence. `npm test` includes this regression.
The declared controls also run through `npm run controls` now that the case
is ready, without changing the task or grader.
