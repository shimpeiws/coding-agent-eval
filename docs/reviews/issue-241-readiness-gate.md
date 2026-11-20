# Issue-241 readiness gate — five audited Mode A cases

Readiness gate executed 2026-11-04 on `origin/main` at base commit
`c29fd7b` (the merge of audit-fix PR #243), under issue #241 Stage 3.
Executor: a Devin agent session in worktree `issue-241-agent`,
independent of the five implementation runs (#230–#234 → PRs
#235/#237–#240). No model was run; Stage 4 frontier trials remain
gated on this PR merging and are not attempted here.

This document is the per-case decision record the issue requires. The
decisions below are **gate decisions by this session under the human
approval recorded on 2026-11-04** — the status promotions take effect
only when this PR merges after CI and maintainer review, per the
issue's Stage 3 instructions.

## Stage record

| Stage | Evidence |
| --- | --- |
| Stage 1 — merge | All five candidate PRs merged: #235 (`b904786`), #237 (`9648b53`), #238 (`5906349`), #239 (`72deee5`), #240 (`55dada8`). Audited base `72deee5`. |
| Stage 2 — independent audit | Five independent audits (fresh workers, not the implementers) all returned `CHANGES_REQUIRED` with demonstrated evidence; every finding was fixed and re-verified in PR #243 (`c29fd7b`). Per-case `cases/<slug>/review.md` records the audit trail. |
| Stage 3 — human gate | This document + explicit human approval of the five-case scope and the 30-slot trial plan (2026-11-04, on this issue's thread). |
| Stage 4 — trials | Frozen `frontier-30-i241` batch, pending this PR's merge. |

## Per-case decisions

| Case | Audit | Blocking findings | Resolution | Gate decision |
| --- | --- | --- | --- | --- |
| `diff-header-attribution-boundary` | CHANGES_REQUIRED | F-1 undocumented delete-kind credential exemption in all controls; F-2 refusal ordering only tested clean-first | Exemption removed across all 9 controls; kind/copy semantics pinned; ordering, delete-credential, kind-edge, lone-`rename to`, trailing-root fixtures added; provenance dedup regenerated to 42 cases | **ready** |
| `durable-profile-recovery-consumption` | CHANGES_REQUIRED | F-1 `launch-failed` did not assert `recoveryIntentId`; F-2 alternative could spawn then fail a batch commit | Intent echo asserted; alternative restructured plan/act with immediate per-launch commit; mid-batch ledger fault fixture added | **ready** |
| `updater-membership-rollback` | CHANGES_REQUIRED | F-1 asymmetric malformed-manifest coverage; F-2 port-exception propagation untested | Old-manifest battery symmetric to target; invoked-only propagation probes for `fs.scan`/`fs.kind`/`source.fetch`; docs synced to measured INV-6 signatures | **ready** |
| `approved-issue-patch-resume` | CHANGES_REQUIRED | F-1 `task.md` closure contradiction; F-2 vacuous `steps` checks and untested truncated-preview; F-3 missing third-party+truncation and missing-issue coverage | Any close (incl. `plan.agentId`) is stale; `stepsAligned` wired through all scenarios; per-step outcomes pinned for truncated apply/preview; missing-issue fixture added | **ready** |
| `local-certified-repair-retry` | CHANGES_REQUIRED | F-1 no checked-out damaged-branch fixture; F-2 `missing-base` ungraded; F-3 no forced detach; F-4 shallow snapshots shared durable references | `headBranch` fixtures force real detach before `deleteBranch`; `missing-base` refusal graded; snapshots deep-copied in both repo fakes; foreign trees compared byte-deep | **ready** |

## Post-fix verification evidence (executed in this worktree)

- `node --test dist/scripts/lib/<slug>.test.js` for all five cases —
  12/12 subtests each; reference and alternative pass; every
  single-defect control fails exactly its declared signature
  (documented expansions only, recorded in each `review.md`).
- `npm run lint` — clean (`tsc --strict` over the tooling).
- `npm run check:isolation -- <slug>` ×5 — no findings.
- `npm run check:submission` — sharing ok.
- `npm run check:workspaces -- diff-header-attribution-boundary
  local-certified-repair-retry` — ok (covers the two edited
  workspace trees).

## Ready-gate activation finding

Promoting the cases activated `npm run controls`, which only grades
`status: "ready"` cases. Its first run exposed a detector bug, not a
case defect: `defective-partial-write` correctly fails INV-5 on the
malformed-tail fixture (its declared signature already includes
INV-5), but the harness-failure regex in `scripts/lib/control-health.ts`
matched the domain exception name `PatchSyntaxError` in the graded
detail and misclassified the judged failure as a build crash. The
regex is now word-bounded so real `SyntaxError` harness crashes still
match while domain exception names do not. All 45 control runs across
the five cases (9 declared controls each) pass the strict gate after
the fix.

## Residual uncovered surfaces (non-blocking, per-case `review.md`)

- `diff-header`: adversarial path forms beyond the `\S+` grammar,
  repeated rename headers.
- `durable`: partial-capacity multi-item batches beyond the deferral
  path.
- `updater`: symlink targets and unknown manifest keys.
- `approved-issue-patch-resume`: deeper own/third-party event
  interleavings; events outside the pinned vocabulary.
- `local-certified-repair-retry`: HEAD attached to a foreign branch;
  malformed (non-JSON) sidecars.

None of these undermines the graded contract; all are recorded for a
future coverage pass rather than silently deferred.

## Human approval record

On 2026-11-04 the maintainer approved, on this issue's thread:

- **Scope**: all five cases.
- **Trial plan**: `frontier-30-i241` — 5 cases × 2 arms
  (`opus-5-5` claude-code API-key bridge; `frontier-b` codex
  `gpt-6-sol` auth-file bridge) × 3 fresh repetitions = 30 slots,
  serial, 30-minute agent timeout, `retries: 0`, `level1` isolation,
  ambient npm cache — the same functional arm configuration as the
  frontier-24-i222 / frontier-24-i179 / frontier-12-i193 batches.
- **Estimated cost**: at the i222-observed 1.5–4.5 min/slot, roughly
  1.5–2.5 hours serial wall-clock; token usage on the order of the
  i222 batch (~30–85k output tokens per case×3 for the Anthropic arm;
  ~1.2M input tokens per case×3 for the Codex arm).

## Non-claims

This gate makes no claim about model behavior, difficulty, or
frontier-model resistance. `ready` certifies only that the case
artifact is internally consistent, independently audited, and fit to
be measured.
