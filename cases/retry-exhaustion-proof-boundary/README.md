# Case — retry-exhaustion-proof-boundary

Mode A reconstruction of the operator re-enqueue guard defect in
`HS-506`, selected in the #144 discovery batch and implemented for
#147. Only explicit exhaustion proof of a run's current incarnation may
authorize operator re-enqueue: consumed retries and transient-failure
entries are stamped on every env failure and are never proof, and a
fresh remote launch must reset carried attempt state.

## Status

`draft`: implemented with deterministic checks; independent source and
contract review is tracked separately. The source issue body was read
directly; linked PR diffs and review snapshots were not fetched, so the
proof surfaces are stated openly in `task.md` rather than claimed as
upstream-verified. No model trial is eligible until independent review
and readiness promotion.

## Components and controls

The public workspace has a throwing `createSupervisor`, types, durable
fake registries (run ledger, env event log, audit log, provisioner) and
component tests. The private grader drives the submitted supervisor
across seeded run records and env events and inspects only durable
surfaces: run records, env events, audit records and issued launch
directives. See `requirements.md` for the requirement-to-observation
map.

The reference is stateless: the run ledger and env event log are the
source of truth. The alternative folds the env-event stream per run and
keeps a private durable launch index under `workDir` for idempotent
re-launch. The combined defect is the historical guard — any consumed
retry authorizes, and the launch path skips the reset. Five
single-mechanism controls exercise a dropped verdict gate,
incarnation-blind markers, a launch that never resets, silent
decisions, and non-idempotent re-launch. See `controls/README.md` for
target checks.

The grader is a child process with the same in-process submitted-code
model as other synchronous cases. It is not an OS security sandbox.
Missing/compiler/import/runtime failures remain distinguishable from
passing judgments.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/retry-exhaustion-proof-boundary.test.js
npm run check:isolation -- retry-exhaustion-proof-boundary
```

The root regression validates all draft controls directly, including
public build/import tests for defective controls so syntax errors
cannot count as successful defect detection. It checks the starter's
judged failure, clean reference replay and unchanged source/grader
identities in fresh stages. Ordinary controls skip draft cases; after
independent review the manifest's same controls run through
`npm run controls`. Recorded outcomes and identities are in
`validation.md`. Private material never enters an agent workspace.
