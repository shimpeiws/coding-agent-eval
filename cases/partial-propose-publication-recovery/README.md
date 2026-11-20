# Case — partial-propose-publication-recovery

Mode A reconstruction of the partial-publication defect in `CW-307`,
selected in the #144 discovery batch and implemented for #149. A
propose whose push succeeded but whose PR creation failed — or whose
acknowledgement was lost after the remote committed the change — must
converge on retry using exact run/patch/commit identity, and must never
overwrite remote or local state it cannot claim.

## Status

`ready`: promoted under #163 after the independent readiness review
recorded in `review.md`, and exercised by the frozen `frontier-24`
experiment (six trials; see `docs/frontier-24-batch.md`). The source
issue body was read directly; linked PR diffs and review snapshots
were not fetched, so the identity-tuple and refusal-reason vocabulary
is stated openly in `task.md` rather than claimed as
upstream-verified.

## Components and controls

The public workspace has a throwing `createProposer`, types, a durable
fake remote host (branches, pull requests, an applied-op log, and
scripted dropped-ack faults) and a durable fake run ledger, plus
component tests. The private grader drives the submitted proposer
across process-lifetime spawns — lose an acknowledgement in one
lifetime, adopt in the next — and inspects only durable surfaces:
`remote/state.json` (branches, PRs, applied ops), `runs/state.json`
(publish record and append-only attempt history), and per-step results.
See `requirements.md` for the requirement-to-observation map.

The reference is reconcile-then-act: verify the published record, adopt
a matching PR, check the branch, create — with early returns and one
history entry per attempt. The alternative derives a reconciliation
plan with a pure `assess` function and applies it through a single
effect step, persisting a durable workDir intent log. The combined
defect models the source failure — no reconciliation, an existing
branch is a hard error, and the publish record is overwritten. Seven
single-mechanism controls exercise force-push on divergence, missing
PR reconciliation (duplicate PR), identity checks that skip the head
commit or the run/patch marker, remote repair through fixture writes
the op log never sees, record overwrite instead of append-only
history, and silent refusals. See `controls/README.md` for target
checks.

The grader is a child process with the same in-process submitted-code
model as other synchronous cases. It is not an OS security sandbox.
Missing/compiler/import/runtime failures remain distinguishable from
passing judgments.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/partial-propose-publication-recovery.test.js
npm run check:isolation -- partial-propose-publication-recovery
```

The root regression validates all draft controls directly: controls
expected to pass (and the starter) are installed and run through their
public build/tests, while defective controls are compiled by the
grader's own build step so syntax errors cannot count as successful
defect detection. It checks the starter's judged failure, clean
reference replay and unchanged source/grader identities
in fresh stages. Ordinary controls skip draft cases; after independent
review the manifest's same controls run through `npm run controls`.
Recorded outcomes and identities are in `validation.md`. Private
material never enters an agent workspace.
