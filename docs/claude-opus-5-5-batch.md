# The claude-opus-5-5 batch — execution record

One single-arm 15-slot batch (`claude-opus-5-5/<case>/opus-5-5/r{1..3}`),
run 2026-10-30 under issue #69. This file is the sanitized record: every
identifier here is a digest, an enum, a count, or a repo-relative path. The
full retained artifacts live under `out/experiments/claude-opus-5-5/` and
are not committed.

## Protocol under test

- Experiment config `experiments/claude-opus-5-5.config.json`, digest
  `sha256:483faf0048aac4c233f65fad0e91a44797e25a71e1fc1f710aad146617d0c224`.
- Plan `experiments/claude-opus-5-5.plan.json`, digest
  `sha256:bf7a82fccbcbde03bd123b7fbef1d3e1ef45c5ffb8825b47be2396a14c32dda3`
  — 5 cases × 1 arm × 3 repetitions = 15 slots, serial order.
- Arm: `opus-5-5`, digest `sha256:577a4147…` — runtime `claude-code`,
  requested model `claude-opus-5-5`, `isolation: level1`,
  `npm_cache: ambient`, `forward_env: ["ANTHROPIC_API_KEY"]` (names only),
  agent timeout 30 min, collect timeout 15 min. The arm's declared
  permission policy (`cell-accept-edits-npm`) names what the runner's
  scaffolded `settings.json` grants inside the cell —
  `defaultMode: acceptEdits` and `Bash(npm *)` — the fix from issue #66
  (PR #68, merged into the branch this batch ran on) that lets claude
  edit the seeded workspace.
- Derived per-trial config (one file, all slots — the bytes every trial's
  `request.json` digests):
  `out/experiments/claude-opus-5-5/opus-5-5.trial.config.json`, digest
  `sha256:65f959e46f4f0a0d8a86c053dae0f5eaadb3f859de7630aa7bc8fbbb16ec51a4`;
  trial ids `claude-opus-5-5-<case>-r<rep>` under
  `out/experiments/claude-opus-5-5/trials/`.
- Runtime/tool versions: yuurei `1.3.0` (pinned), claude `2.1.314`,
  node v24, darwin-arm64.

## What ran

All 15 planned slots produced a validly judged trial — 17 launches, 2
invalid attempts, 2 replacements, 15 judged submissions. The journal
(`out/experiments/claude-opus-5-5/journal.jsonl`) carries `launched`,
`invalid_attempt`, and `replacement` entries binding every slot to its
attempts, and the generated report reconciles to planned 15 / started 15 /
judged 15 / invalid 0 / unstarted 0 / extras 0 under journal binding.

Two first attempts on the r3 block failed at the provider boundary: the
Anthropic workspace usage limit cut them off (`API Error: 400 … regain
access on 2026-11-01 at 00:00 UTC` in `result.txt`), one after 3 s with
zero observed tokens, one after 65 s mid-work. Both were journaled as
`invalid_attempt` (`anthropic-workspace-usage-limit`), preserved under
`out/experiments/claude-opus-5-5/invalid-attempts/` — outside the trials
root the report counts — and replaced once the limit was raised:
`claude-opus-5-5-<case>-r3-b`. Neither invalid attempt counts as a model
outcome.

| Case | r1 | r2 | r3 |
|---|---|---|---|
| completed-run-adoption | pass | pass | pass |
| durable-review-state | fail | pass | fail |
| bound-verification-profile | fail | fail | fail |
| publication-evidence-recovery | pass | pass | fail (replacement) |
| independent-review-dispatch | pass | pass | pass (replacement) |

Every valid trial's `--collect` regrade (grade t2) reproduced the original
outcome exactly — 15/15 replays agree (17/17 counting the two preserved
invalid attempts, whose unchanged-seed fail verdicts also replayed); no
model was relaunched during collection.

Failing invariants (grade t1):

| Slot | Violated invariants |
|---|---|
| durable-review-state r1 | INV-5, INV-8 (of 8) |
| durable-review-state r3 | INV-5, INV-8 (of 8) |
| bound-verification-profile r1 | INV-2, INV-3, INV-4, INV-11 (of 12) |
| bound-verification-profile r2 | INV-2, INV-3, INV-4, INV-11 (of 12) |
| bound-verification-profile r3 | INV-2, INV-3, INV-4, INV-11 (of 12) |
| publication-evidence-recovery r3 (replacement) | INV-6 (of 7) |

All judged submissions contain real, substantial edits — none is an
unchanged seed. bound-verification-profile failed the same four
invariants in all three repetitions (the same four gpt-6-sol missed in
pilot-12-codex), durable-review-state failed the same two in both its
losses, and publication-evidence-recovery's single loss was on INV-6 —
also the invariant gpt-6-sol missed there.

## Usage, cost, and timing coverage

- Usage observed on all 15 judged slots: output tokens 8,356–47,648 per
  slot (total ≈ 270 k); direct input tokens are tiny (≤ 40 per slot)
  because the workload rides the prompt cache (cache-read input ≈ 5.15 M
  total); `dropped_aliases: ["cache_creation_input_tokens"]` on every
  slot.
- Cost: `reported` on all 15 — API-key auth exposes real USD cost,
  $0.31–$1.41 per slot, ≈ $8.86 total (no `absent` cost on any slot).
- Execution wall time: 79 s – 455 s per slot, well inside the 30-min bound;
  bound-verification-profile is the slow case (300–455 s).
- Model identity: requested `claude-opus-5-5` on every slot; resolved
  `claude-opus-5-5` on every slot — no fallback occurred.
- Isolation: `level1` on every slot. As documented, this covers
  configuration/environment separation only — same-user filesystem
  visibility remains a recorded residual, not a containment guarantee.

## Credential hygiene

- `forward_env` carried the name `ANTHROPIC_API_KEY` only; the value was
  exported in the controller's environment and never written to any
  record — a recursive grep for the key value over
  `out/experiments/claude-opus-5-5/` finds zero matches, and no
  `sk-ant-*` string appears anywhere in retained evidence.
- The interactive OAuth login was expired and unused; the batch ran
  entirely on the env-name credential bridge.

## What this batch does and does not support

**Supports:** the pipeline holds end to end under claude-code with a real
frontier model — seed → isolated write-enabled cell → frozen submission →
offline grade → replay — with attributable records on all 15 slots (plan/
config/arm digests, journaled slot↔trial bindings, per-slot usage, real
cost, resolved model identity, yuurei run ids). Model outcomes are
informative: `claude-opus-5-5` passes completed-run-adoption and
independent-review-dispatch in all 3 reps, splits durable-review-state
1/3 and publication-evidence-recovery 2/3, and fails
bound-verification-profile in all 3 reps on the same four invariants.

**Does not support:** any cross-arm claim — this is a single-arm batch;
the per-case patterns rhyme with pilot-12-codex's `gpt-6-sol` results
(same four bound-verification-profile misses, same INV-6 miss on
publication-evidence-recovery) but runtime, auth mechanism, and model
differ together, so no model ranking follows. Pass rates are observations
of `claude-opus-5-5` under API-key auth with acceptEdits+npm cell
permissions, not a capability ranking — though resolved model identity
was confirmed `claude-opus-5-5` (no fallback) on every slot. Two ordering
caveats, recorded rather than claimed away: slots ran serially
repetition-major with every case at the same position within a
repetition, so slow environmental drift can correlate with a repetition
or a case — and the API-limit invalid attempts landed in the r3 block, so
the two replacements ran last, minutes after the rest of r3.

## Follow-ups

- This batch ran under the pre-executor manual flow — serial
  `npm run trial -- --execute` with `launched`/`invalid_attempt`/
  `replacement` entries journaled by hand (ledger:
  `out/experiments/claude-opus-5-5/journal.jsonl`, console record:
  `batch.log`). A real executor (`npm run experiment -- --run`,
  `runner/lib/batch.ts`) landed on main concurrently (PR #70); a future
  batch can journal the same entries automatically.
- Provider-side usage limits are a real invalid-attempt source at batch
  scale: the 400 surfaced inside the agent run (exit 1, partial or zero
  work), not at launch, so it produced a gradeable frozen submission —
  only `result.txt` and the token profile distinguish it from a model
  failure. A future executor should classify zero-token/short-run
  attempts before grading.
- `independent-review-dispatch` is ready and in the batch but absent from
  the `case` matrix in `.github/workflows/ci.yml`.
- `finding-ledger-across-heads` reached `ready` after this plan froze
  (PR #70; the ready set has since grown further) — these cases are
  outside the issue's named five-case scope.
