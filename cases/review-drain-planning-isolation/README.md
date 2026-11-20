# Case — review-drain-planning-isolation

Mode A case from the PR-316 candidate ledger (`docs/candidates/PR-316.md`),
mechanism C4 — planning-vs-commit effect authority in a review publication
drain. Implemented under #124 after the 13-case corpus analysis ranked it
as an available implementation option. Status: **draft**; the independent
readiness review required before `ready` has not run.

## What this case measures

Whether an agent scopes side effects to the pass that owns them. A durable
drain stages publication intents; `commit()` performs remote-bound work and
records evidence; `plan()` is a dry run that inspects queued work and
remote markers. The contract is *effect authority*: planning must not
consume remote publication attempts or terminally settle remote-bound
jobs, yet it may discharge the purely local obligations a confirmed remote
marker already justified. A later commit must still do the required remote
work exactly once. The grader asserts literal post-conditions on the fake
remote, the evidence directory and job snapshots — not whether plan and
commit "agree".

## Source mapping and retained boundary

The PR-316 record describes two planning defects in one drain feature:

- **C4a — observed**: the dry-run/planning pass charged each planned
  publication as a consumed attempt, exhausting the bounded retry budget
  before any commit ran. Reproduced as `defective-attempt-in-plan` and as
  part of the combined `defective` control.
- **C4b — code-read evidence only**: remote-marker recovery settled
  remote-bound jobs in plan mode, so a marker under the job's key ended
  the job without its staged publish ever landing. Reproduced as
  `defective-settle-on-marker` and inside `defective`.

Both halves live on one decision surface — *which effects a plan pass may
perform* — so they form one coherent contract rather than a bundle. The
public-policy decision that accompanies them is documented in
`task.md` and `provenance.md`: planning may inspect remote state and may
complete evidence-only settlement, but remote-bound effects and terminal
transitions belong to commit alone.

## Distinctness versus existing cases

- `publication-evidence-recovery` is a single-actor outbox contract —
  ordering and evidence for one writer's own publishes. This case is the
  *mode* axis: two passes with different effect authority over shared
  durable state.
- `lifecycle-budget-escalation` counts a budget to trigger escalation;
  here the attempt budget is a resource planning must not consume at all.
- `durable-review-state` checks restart durability; restart is a carrier
  here (INV-6), not the contract — the graded surface is what each pass
  is allowed to do.
- `independent-review-dispatch` and `bound-verification-profile` share no
  surface: no reviewer-independence or profile-binding semantics exist here.

## Layout and grading

`workspace/` contains the durable `FakeRemote`, the `FileEvidenceSink` /
`FailingEvidenceSink` injection points, the public types and smoke tests.
`task.md` pins the whole contract: the two obligations per job, the
confirmed-vs-stale marker rule, exactly which local effects planning may
perform, and the bounded-attempt terminal state. The private grader drives
deterministic scenarios — clean drain, plan-before-commit, confirmed and
stale markers, evidence-write failure, close/reopen and permanent refusal —
and asserts literal post-conditions. See `requirements.md` for the
assertion map and `controls/README.md` for the control set.

## Validation

Synthetic authoring checks are recorded in `validation.md` and
`docs/validation.md`: root lint/tests, the control signature regression,
isolation, clean replay and prepared-workspace contents. These are not
measured model trials. The case stays `draft` until a separate independent
readiness review promotes it; `npm run controls` skips it meanwhile.
