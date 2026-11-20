# Provenance — review-drain-planning-isolation

Maintainer-only; never copied to an agent workspace.

- Incident label: `PR-316` — a merged upstream pull request implementing a
  durable review-publication drain with a planning (dry-run) pass. Captured
  head `af1b2ae502ff0fa9e57e2a98286755785e03728a`, merge-base
  `e9454691ce6386d3e453ef16c4874603633cf17d`. Revisions are opaque
  identifiers; the upstream repository is private and may not be linked or
  referenced by URL.
- Source lead: mechanism **C4 — planning-vs-commit effect authority** in
  `docs/candidates/PR-316.md`, selected by the 13-case corpus comparison as
  the next implementation option for this environment axis.

## Observed versus reconstructed

- **C4a — observed.** The dry-run path consumed the bounded publication
  attempt budget for each job it merely planned to publish; a recorded fix
  and its test exist in the incident record. `defective-attempt-in-plan`
  reproduces the mechanism on its own.
- **C4b — code-read evidence only.** Marker-based recovery settled
  remote-bound jobs during plan mode: a remote row carrying the job's key
  ended the job without its own publish landing. This half rests on reading
  the recovered code path, not on an independently executed reproduction;
  the ledger's verification column marks it accordingly.
  `defective-settle-on-marker` reproduces the mechanism.

The upstream defect was a combined condition — the same plan pass did both —
which is why `defective` carries both halves together, while the two single
defects isolate each axis for grading diagnosis.

## Coherent contract and exclusions

The retained boundary is one public contract: *which effects each pass may
perform over the shared durable drain*. Everything else in the incident —
the surrounding pipeline features, unrelated reviewers, deployment details —
is excluded. The single effect-authority surface keeps the case coherent:
the attempt budget, the marker rule, the evidence obligation and the
terminal `stopped` state all exist to make the plan/commit split judgeable.

## Eval-side contract decisions (not upstream spec)

- The job vocabulary (`open` / `settled` / `stopped`), the plan actions
  (`publish` / `finish` / `done` / `stop`) and the commit outcomes
  (`published` / `recovered` / `failed` / `stopped`) are pinned here for
  deterministic grading. Upstream spoke of a dry run and marker recovery,
  not of this literal vocabulary.
- **Planning may do local evidence work.** A blanket "no mutation in plan
  mode" rule would be unfair: the source record shows the fix preserved
  evidence-side progress. A job whose remote obligation a confirmed marker
  already discharged and whose only gap is a missing reconciliation record
  may be settled during planning — or deferred to commit; both are
  accepted. The settlement is atomic: never the record without the settle,
  never the settle without the record.
- **Planning may cache remote observations** in its own durable store; the
  contract is about effects, and a cached observation is invisible to the
  remote and to later commits' reconciliation.
- A **confirmed marker** requires intent equality, not just key equality:
  a marker under the job's key carrying a different intent is stale and
  discharges nothing — the job still owes its own publish, which lands a
  second row. This discrimination is what makes C4b gradeable.
- Attempts count real `remote.publish` calls only; failed attempts are
  evidence-recorded too. `stopped` is terminal and never retried.
- Whether the drain stores state as a snapshot, a journal or anything else
  inside `workDir` is unconstrained; the `alternative` control demonstrates
  an append-only journal with a pure planner.

## Sharing and licence

All intents, keys, ids and job shapes are newly authored synthetic values.
No private source bytes, identifiers, paths, host data or upstream URLs are
included. Code and documentation are contributed under this repository's
MIT licence; lockfiles reuse the existing pinned public registry toolchain.
