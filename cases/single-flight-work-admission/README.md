# Case: single-flight-work-admission

Mode A reconstruction of observed work-admission incidents in the source
repositories: a scheduler-issued card and a manual start minting two live
work items for one subject under different keys, a timeout replan racing
a foreign-driver salvage it could not see, dead records counted as active
inventory, other lanes' work counted toward a slot, and group-label reuse
misidentifying distinct subjects. Implemented under #127; no model
failure is presumed.

## Status and review gate

`draft`: implementation and deterministic validation are supplied, but the
independent author review required by #127 is not complete. Do not add the
case to measured plans or change it to `ready` until source fidelity, the
explicit contract, both correct designs and the defect controls have been
reviewed. No new frontier trials have been launched. Follow-up
measurements belong to #84 under a frozen protocol after the review gate.

## Layout and grading

`workspace/` contains only the TypeScript API, an in-memory inventory, the
throwing starter and component tests. `task.md` states every observable
requirement including the live-status set, the scoping rule, the liveness
contract and the audited override. The private grader owns its seeded
inventories, scripted liveness signals and recorded audit sinks; it never
imports or runs a control solution while grading a submission.
`controls/` contains two independently structured correct
implementations, a combined mint-everything defect and five targeted
defects covering key/label dedup, dead-record occupancy, lane-blind
liveness, cross-scope occupancy and silent overrides.

The private grader compiles and imports the submitted entry point, then
drives mint requests across producer paths and checks refusal/occupant
identity, dead-record accounting, liveness suppression, scope isolation,
audit trails and subject-identity matching. Only the observable contract
matters; the admission structure is not prescribed. See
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
node --test dist/scripts/lib/single-flight-work-admission.test.js
npm run check:isolation -- single-flight-work-admission
```

The root regression test grades all controls even while this case is
draft, runs the reference/alternative/starter public tests, requires the
starter to fail by judged invariants, and replays the reference in clean
grading copies. `npm test` includes this regression. The ordinary
`npm run controls` intentionally skips draft cases; after review, the
same declared controls run there without changing the task or grader.
