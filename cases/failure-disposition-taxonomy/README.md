# Case: failure-disposition-taxonomy

Mode A reconstruction of observed failure-classification incidents in the
source repositories: permanent refusals retried forever, transient
environment failures settled terminally, in-dispatch deadlines conflated
with provider outages, substantive results re-dispatched blindly, and
bound-exceeded inputs producing nothing instead of a flagged reduced
result. Implemented under #125; no model failure is presumed.

## Status and review gate

`draft`: implementation and deterministic validation are supplied, but the
independent author review required by #125 is not complete. Do not add the
case to measured plans or change it to `ready` until source fidelity, the
explicit contract, both correct designs and the defect controls have been
reviewed. No new frontier trials have been launched. Follow-up measurements
belong to #84 under a frozen protocol after the review gate.

## Layout and grading

`workspace/` contains only the TypeScript API, a scripted executor test
double, the throwing starter and component tests. `task.md` states every
observable requirement including the failure-class table and the degraded
mode contract. The private grader owns its scripted executors and literal
disposition expectations; it never imports or runs a control solution
while grading a submission. `controls/` contains two independently
structured correct implementations, a combined flat-retry defect and six
targeted defects covering both misclassification directions.

The private grader compiles and imports the submitted entry point, then
drives scripted attempt sequences through a recording executor and checks
dispositions, attempt counts, retry contexts, terminal reasons, degraded
marking and per-operation faithfulness. Only the observable contract
matters; the classification and loop structure are not prescribed. See
`requirements.md` for the complete assertion map.

Like the existing synchronous cases, this runs in a subprocess but is not
an OS security sandbox. A submission that deliberately tampers with the
grader runtime is outside this isolation model; a hanging/exiting
submission cannot produce a passing judgment without the harness receiving
a valid result.

## Reproducible validation

After root `npm ci` (Node 24):

```sh
npm run lint
npm run build
node --test dist/scripts/lib/failure-disposition-taxonomy.test.js
npm run check:isolation -- failure-disposition-taxonomy
```

The root regression test grades all controls even while this case is
draft, runs the reference/alternative/starter public tests, requires the
starter to fail by judged invariants, and replays the reference in clean
grading copies. `npm test` includes this regression. The ordinary
`npm run controls` intentionally skips draft cases; after review, the same
declared controls run there without changing the task or grader.
