# Case — unbound-shadow-findings-provenance

Mode A reconstruction of the silent-drop defect in `HS-493`, selected in
the #144 discovery batch and implemented for #146. Shadow-review
findings on a published but unbound lane-produced PR must be retained
and rebound only with affirmative provenance; foreign PRs remain
non-writable but are never dropped silently.

## Status

`ready`: promoted under #163 after the independent readiness review
recorded in `review.md`, and exercised by the frozen `frontier-24`
experiment (six trials; see `docs/frontier-24-batch.md`). The source
issue body was read directly; linked PR diffs and review snapshots
were not fetched, so the provenance-rule enumeration is stated openly
in `task.md` rather than claimed as upstream-verified.

## Components and controls

The public workspace has a throwing `createRouter`, types, durable fake
registries (PR catalog, run ledger, converge dispatcher, event log) and
component tests. The private grader drives the submitted router across
process-lifetime spawns — park in one lifetime, bind in the next — and
inspects only durable surfaces: event-log records, minted converge
cards, and per-step results. See `requirements.md` for the
requirement-to-observation map.

The reference is stateless: the durable event log is the source of truth
for each event's latest disposition. The alternative owns a durable
decision index under `workDir` and folds typed claim objects. The
combined defect is the historical gate — managed-bind and unbound-park
only, with a silent drop otherwise. Seven single-mechanism controls
exercise bind-all, shadow-as-managed, dropped findings payloads,
`pr: null` as provenance, parked-mints-card, no-park, and duplicate
redelivery. See `controls/README.md` for target checks.

The grader is a child process with the same in-process submitted-code
model as other synchronous cases. It is not an OS security sandbox.
Missing/compiler/import/runtime failures remain distinguishable from
passing judgments.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/unbound-shadow-findings-provenance.test.js
npm run check:isolation -- unbound-shadow-findings-provenance
```

The root regression validates all draft controls directly, including
public build/import tests for defective controls so syntax errors cannot
count as successful defect detection. It checks the starter's judged
failure, clean reference replay and unchanged source/grader identities
in fresh stages. Ordinary controls skip draft cases; after independent
review the manifest's same controls run through `npm run controls`.
Recorded outcomes and identities are in `validation.md`. Private
material never enters an agent workspace.
