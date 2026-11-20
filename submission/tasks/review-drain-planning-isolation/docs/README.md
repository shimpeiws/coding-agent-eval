# review-drain-planning-isolation

## What this task measures

Whether an agent scopes side effects to the pass that owns them. A durable
drain stages publication intents; `commit()` performs remote-bound work
and records evidence; `plan()` is a dry run that inspects queued work and
remote markers. The contract is *effect authority*: planning must not
consume remote publication attempts or terminally settle remote-bound
jobs, yet it may discharge the purely local obligations a confirmed remote
marker already justified. A later commit must still do the required remote
work exactly once. The grader asserts literal post-conditions on the fake
remote, the evidence directory and job snapshots — not whether plan and
commit "agree".

Two historical planning defects sit on this one decision surface:

- a dry-run/planning pass charged each planned publication as a consumed
  attempt, exhausting the bounded retry budget before any commit ran
  (reproduced as `defective-attempt-in-plan`);
- remote-marker recovery settled remote-bound jobs in plan mode, so a
  marker under the job's key ended the job without its staged publish
  ever landing (reproduced as `defective-settle-on-marker`).

## Package layout

- `task/` — agent-visible starter repository: the durable `FakeRemote`,
  the `FileEvidenceSink` / `FailingEvidenceSink` injection points, public
  types and smoke tests; `TASK.md` is the task statement.
- `grader/` — the frozen grader used for the recorded verdicts; drives
  deterministic scenarios (clean drain, plan-before-commit, confirmed and
  stale markers, evidence-write failure, close/reopen, permanent refusal)
  and asserts literal post-conditions.
- `controls/` — `reference/`, `alternative/`, the combined `defective/`
  and single-defect overlays; see `controls/README.md` and
  `controls/EXPECTATIONS.json`.
- `docs/requirements.md` — contract-to-invariant mapping;
  `docs/validation.md` — the recorded verification runs from the source
  repository.
- `evidence/` — the frozen judged submissions, recorded verdicts, and
  `SHA256SUMS` for replay; see `evidence/README.md`.

## Observed failure

Four submissions deferred stopping until a later call instead of stopping
on the final refused commit (INV-7). Per-trial outcomes are in
`evidence/verdicts/`.
