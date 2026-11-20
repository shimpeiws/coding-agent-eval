# Case: executor-stage-parity

Mode A reconstruction of observed stage-parity incidents in the source
repositories: an alternate executor that reported a fix as delivered
without ever publishing it to the head, an input payload that never
reached the remote replica, a failed effect publish that never surfaced
in the result, a boundary record missing a required field, and a report
that claimed effects verified against a stale head. Implemented under
#129; no model failure is presumed.

## Status and review gate

`draft`: implementation and deterministic validation are supplied, but the
independent author review required by #129 is not complete. Do not add the
case to measured plans or change it to `ready` until source fidelity, the
explicit contract, both correct designs and the defect controls have been
reviewed. No new frontier trials have been launched. Follow-up
measurements belong to #84 under a frozen protocol after the review gate.

## Layout and grading

`workspace/` contains only the TypeScript API, the throwing starter and
component tests. `task.md` states every observable requirement including
the boundary record check, input delivery, effect verification bound to
the job head, the derived-verdict rule and the evidence export. The
private grader owns its scripted executor adapters, input oracle,
verification oracle and evidence sink; it never imports or runs a
control solution while grading a submission. `controls/` contains two
independently structured correct implementations, a combined
claim-everything defect and six targeted defects covering partial input
delivery, stale-head acceptance, self-asserted verdicts, skipped
contract checks, missing evidence export and unfaithful reports.

The private grader compiles and imports the submitted entry point, then
drives runs through scripted primary and alternate executors and checks
delivered inputs, executed calls, verdicts, causes, and the exported
evidence — on success and failure alike. Only the observable contract
matters; the runner's structure is not prescribed. See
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
node --test dist/scripts/lib/executor-stage-parity.test.js
npm run check:isolation -- executor-stage-parity
```

The root regression test grades all controls even while this case is
draft, runs the reference/alternative/starter public tests, requires the
starter to fail by judged invariants, and replays the reference in clean
grading copies. `npm test` includes this regression. The ordinary
`npm run controls` intentionally skips draft cases; after review, the
same declared controls run there without changing the task or grader.
