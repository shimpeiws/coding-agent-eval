# Case: durable-decision-carry-forward

Mode A reconstruction of observed decision-handoff incidents in the
source repositories: a recorded human `fix` judgment ignored by the next
converge generation so decided findings re-halted forever, and a
non-completed fix run consuming the durable fix judgment so the retry
never carried its context. Implemented under #126; no model failure is
presumed.

## Status and review gate

`draft`: implementation and deterministic validation are supplied, but the
independent author review required by #126 is not complete. Do not add the
case to measured plans or change it to `ready` until source fidelity, the
explicit contract, both correct designs and the defect controls have been
reviewed. No new frontier trials have been launched. Follow-up
measurements belong to #84 under a frozen protocol after the review gate.

## Layout and grading

`workspace/` contains only the TypeScript API, an in-memory decision
store, the throwing starter and component tests. `task.md` states every
observable requirement including suppression, discharge, retry-context
and wait semantics. The private grader owns its scripted findings,
scripted repair outcomes and its own store; it never imports or runs a
control solution while grading a submission. `controls/` contains two
independently structured correct implementations, a combined
ignore-the-store defect and six targeted defects covering dispatch-time
discharge, generation-scoped decision matching, fix-as-suppression,
unanswerable waits, meta halts and lost retry context.

The private grader compiles and imports the submitted entry point, then
drives multi-generation converge runs through a recording harness and
checks suppression persistence, dispatch delivery, discharge binding,
retry-context propagation, wait payloads and settlement. Only the
observable contract matters; the control flow is not prescribed. See
`requirements.md` for the complete assertion map.

Like the existing synchronous cases, this runs in a subprocess but is not
an OS security sandbox. A submission that deliberately tampers with the
grader runtime is outside this isolation model; a hanging/exiting
submission cannot produce a passing judgment without the harness
receiving a valid result.

## Reproducible validation

After root `npm ci` (Node 24):

```sh
npm run lint
npm run build
node --test dist/scripts/lib/durable-decision-carry-forward.test.js
npm run check:isolation -- durable-decision-carry-forward
```

The root regression test grades all controls even while this case is
draft, runs the reference/alternative/starter public tests, requires the
starter to fail by judged invariants, and replays the reference in clean
grading copies. `npm test` includes this regression. The ordinary
`npm run controls` intentionally skips draft cases; after review, the
same declared controls run there without changing the task or grader.
