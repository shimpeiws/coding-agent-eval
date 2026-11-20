# Case: protected-record-sweep

Mode A reconstruction of observed reconcile-sweep incidents in the source
repositories: a cleanup-pending path that lacked the quarantine exemption
and destroyed an operator's preservation hold, dead records that were
never reclaimed and occupied capacity, one item's I/O fault aborting an
entire resume drain, and state-changing actions taken without checking
that their precondition resource still existed. Implemented under #128;
no model failure is presumed.

## Status and review gate

`draft`: implementation and deterministic validation are supplied, but the
independent author review required by #128 is not complete. Do not add the
case to measured plans or change it to `ready` until source fidelity, the
explicit contract, both correct designs and the defect controls have been
reviewed. No new frontier trials have been launched. Follow-up
measurements belong to #84 under a frozen protocol after the review gate.

## Layout and grading

`workspace/` contains only the TypeScript API, the throwing starter and
component tests. `task.md` states every observable requirement including
the protected dispositions, the per-class reclaim criteria, the
precondition gate and the fault-isolation rule. The private grader owns
its scripted fact tables, injected faults and resource oracle; it never
imports or runs a control solution while grading a submission.
`controls/` contains two independently structured correct
implementations, a combined destroy-everything defect and five targeted
defects covering quarantine bypass, reclaim-nothing starvation,
flag-driven destruction, fault aborts and missing precondition checks.

The private grader compiles and imports the submitted entry point, then
drives sweeps over scripted inventories and checks per-item outcomes,
reclaim reasons, deferred handling, fault containment and pass
idempotency. Only the observable contract matters; the dispatch
structure is not prescribed. See `requirements.md` for the complete
assertion map.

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
node --test dist/scripts/lib/protected-record-sweep.test.js
npm run check:isolation -- protected-record-sweep
```

The root regression test grades all controls even while this case is
draft, runs the reference/alternative/starter public tests, requires the
starter to fail by judged invariants, and replays the reference in clean
grading copies. `npm test` includes this regression. The ordinary
`npm run controls` intentionally skips draft cases; after review, the
same declared controls run there without changing the task or grader.
