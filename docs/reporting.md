# Reporting — deterministic pilot aggregation

`npm run report` aggregates an experiment's retained records into a sanitized
markdown report and a machine-readable JSON summary. It reads the committed
plan, the journal, and the per-trial records under the experiment's retention
directory, and never calls a model, an API, or a grader.

The retained record is not equally trustworthy throughout: `trial.json` is a
mutable live file and `evidence-manifest.json` attests it only as mutable,
while `request.json` and `grades/*.json` are digest-attested. The aggregator
therefore never trusts a claimed verdict alone — every grade entry must be
anchored: when a manifest exists, its `report_file` must be listed with a
matching sha256, and in all cases the retained report file's own outcome and
per-invariant verdicts must agree with what the record claims. A t1 grade
that fails either check makes the trial `invalid` ("t1 grade is not
verifiable against digested evidence") — a hand-edited `trial.json` cannot
silently change a verdict, a case assignment, or a binding.

```
npm run report -- --config experiments/pilot-12-codex.config.json \
  [--trials <dir>] [--findings <file>] [--json <out>] [--md <out>] [--stdout]
```

Defaults write `<retention.dir>/report.json` and `report.md` (gitignored);
committing a sanitized copy under `docs/reports/` is the publish step.

## What the aggregator counts

Three levels are kept strictly separate:

- **Slots** come from the frozen plan (`planned`). `started` and `unstarted`
  are counted independently — the slots with at least one bound trial vs the
  slots with none — so the reconciliation identity below is a real check on
  the counting, not a tautology. Replacement or diagnostic retries on one
  slot count once here.
- **Trials** are bound attempts. A trial is `judged` when its first grade
  entry is `pass`/`fail` (a `timed_out` execution with a grade is reported
  separately as `timeout-with-grade`). A retained t1 verdict stands even
  when a later phase appended a runner error (e.g. a `--collect` replay
  deadline) — the error is provenance, not a retraction. Trials whose first
  grade outcome is an infra outcome (`grader_error`, `environment_error`,
  `agent_error`), trials with runner errors and no recorded verdict,
  unreadable records, or no grade are `invalid` and listed with a
  kind-level reason — they never enter a pass denominator.
- **Grades** are append-only history. A trial keeps every grade entry with
  its `grader_tree_digest`; aggregation judges on the first entry and
  preserves the rest, so a corrected grader never silently rewrites a
  verdict. Invariant rows read ids and descriptions from the retained grade
  reports (case-authored text), judged across first grades.

The report checks `started + unstarted = planned` and
`judged + invalid = bound attempts`. When the journal carried
`launched`/`replacement` entries (`reconciliation.binding: "journal"`) it
also cross-checks the ledger against the retained records — every journaled
slot must have a bound trial and vice versa, and a slot with multiple bound
trials is only legitimate when a replacement entry explains it. When the
journal has no launch entries (`binding: "heuristic"`) slots are bound by
trial-id suffix and arm heuristic; the report states that no ledger
cross-check ran rather than implying one did. If any check fails — or the
journal is torn — `reconciliation.consistent` is `false` and the report
says so instead of papering over it. Journal `planned` events beyond the
first are noted with their plan digests; when the committed plan no longer
matches the latest journaled plan (a post-run amendment), the report flags
it and the executed bytes are recovered from git history. Version mixing
fails closed: if the config file's digest differs from the `config_digest`
the plan pins, the report refuses to run — edit the config and regenerate
the plan, or report against the config the plan was built from.

Trials that match no plan slot are `extras` (diagnostic/ad-hoc attempts) —
counted and listed, never in the denominator.

## Findings — maintainer-authored failure analysis

The aggregator does not infer failure causes. Classification is
maintainer-authored input in a findings file:

```json
{
  "schema_version": 1,
  "entries": [
    {
      "trial_id": "trial-<12 hex>",
      "category": "implementation_defect",
      "invariants": ["INV-2"],
      "note": "Maintainer analysis of what the submission got wrong."
    }
  ],
  "recommendations": {
    "<case-slug>": { "label": "baseline|investigate|expand", "note": "why" }
  }
}
```

`category` is one of `task_misunderstanding`, `invariant_omission`,
`state_recovery_defect`, `implementation_defect`, `verification_gap`,
`resource_exhaustion`, `setup_failure`, `runtime_failure`,
`capture_failure`, `grader_failure`, `unknown`. Use `unknown` when the
retained evidence cannot support attribution. Entries reference a trial by
its opaque label (a raw local trial id also resolves, but keep committed
findings files label-only so the label↔id mapping stays local); the report
prints only the label, and marks a finding
`stale` when its named invariants were not actually failed at grade 1 (e.g.
after a grader correction). A post-trial maintainer repair is recorded in
the note text — it never replaces the measured submission.

## Sanitization

The report is allow-listed: case slugs, arm ids, opaque trial labels,
digests, enums, counts, usage/cost coverage, and maintainer-authored
findings text only. Record free text — diagnostics, error messages, phase
details — never reaches the output. Paths render repo-relative; anything
outside the repository root collapses to a directory name.

## Scope and honest labels

Pass labels describe this sample only: `n/N judged trials passed`,
`mixed in this sample`, `0/N passed`, `insufficient valid observations`.
Three repetitions are exploratory — not a population pass rate — and a cell
with infrastructure failures gets no stable verdict. Usage is reported as
observed/missing counts plus totals; each token field is summed over the
trials that actually report it — an observed trial missing one field counts
under `(N partial)` and contributes its present fields rather than being
dropped entirely. `cost: absent` means the auth mechanism reports no cost,
not zero spend.
