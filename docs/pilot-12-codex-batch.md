# The pilot-12-codex batch — execution record

One codex-only 12-slot batch (`pilot-12-codex/<case>/frontier-b/r{1..3}`),
run 2026-10-30 under issue #55. This file is the sanitized record: every
identifier here is a digest, an enum, a count, or a repo-relative path. The
full retained artifacts live under `out/experiments/pilot-12-codex/` and are
not committed.

## Protocol under test

- Experiment config `experiments/pilot-12-codex.config.json`:
  **at execution** the config digest was
  `sha256:bdddee9fc67e05e538cff8e07bd1855712f0afce8542ca6c04454d87bf7791b0`.
  The committed config (digest
  `sha256:1b91e403abd0212c98f1d702fc4f04cc2e2631ad294a393a5f03b68c07fc7cdf`)
  differs only in the arm's free-text `notes`, amended post-run to match
  pilot-24's frontier-b exactly.
- Plan `experiments/pilot-12-codex.plan.json`:
  **at execution** the plan digest was
  `sha256:349dd173570c1d702f0acea87f985e92ec9826131e7a6c3795f105d45c1f6da6`
  — 4 cases × 1 arm × 3 repetitions = 12 slots, serial order. The
  committed plan (digest
  `sha256:7997c877e38a5851d90b1c5e61cd4c1e0fdde0cb98cada968ff5c07cbd61aba4`)
  differs in the embedded `config_digest` and arm digest (both moved by
  the notes amendment) and in `confounds` text: two-arm boilerplate was
  replaced by an accurate single-arm set ("no cross-arm difference is
  measured" plus the serial-ordering confound over repetitions and case
  positions). Slot set and order are unchanged.
- Arm digests: the executed plan recorded `sha256:a7725c…` for
  frontier-b (pre-amendment notes); the committed plan records
  `sha256:da7e58…`, identical to pilot-24's frontier-b — the parsed arm
  object is now the same, so this batch's results remain comparable
  with a future frontier-a batch over the same cases. The amendment
  touched only `notes`; no semantic arm field changed.
- Executed bytes: the config/plan the batch ran under are preserved in
  git history — commit `f73e01a` on this branch holds the pre-amendment
  files (`config_digest` `bdddee9f…`, `plan_digest` `349dd173…` above).
- Arm: `frontier-b` — runtime `codex`, requested model `gpt-6-sol`,
  `isolation: level1`, `npm_cache: ambient`, `credential_bridge:
  codex-auth-file`, agent timeout 30 min, collect timeout 15 min.
- Derived per-trial config (one file, all slots — the bytes every
  trial's `request.json` digests):
  `out/experiments/pilot-12-codex/frontier-b.trial.config.json`, digest
  `sha256:13fc0821b8423d4a8ae05c9a3e8b07518b7175ea734f4473b11d4c9212169f03`;
  trial ids `pilot-12-codex-<case>-r<rep>` under
  `out/experiments/pilot-12-codex/trials/`.
- Runtime/tool versions: yuurei `1.3.0` (pinned), codex-cli `0.165.0`,
  node v24, darwin-arm64.

## What ran

All 12 slots launched exactly once, exited `0`, froze a submission, and
graded it — no infrastructure or environment failure occurred, so every
outcome below is a *model* outcome, not a pipeline verdict.

| Case | r1 | r2 | r3 |
|---|---|---|---|
| completed-run-adoption | pass | pass | pass |
| durable-review-state | pass | pass | pass |
| bound-verification-profile | fail | fail | fail |
| publication-evidence-recovery | pass | pass | fail |

Every slot's `--collect` regrade (grade t2) reproduced the original outcome
exactly — 12/12 replays agree; no model was relaunched during collection.

Failing invariants (grade t1, first retained grade per slot):

| Slot | Violated invariants |
|---|---|
| bound-verification-profile r1 | INV-2, INV-3, INV-4, INV-11 (of 12) |
| bound-verification-profile r2 | INV-2, INV-3, INV-4, INV-11 (of 12) |
| bound-verification-profile r3 | INV-1 through INV-12 (all) |
| publication-evidence-recovery r3 | INV-6 (of 7) |

All failing submissions contain real, substantial edits — none is an
unchanged seed. bound-verification-profile r3 rewrote different files than
r1/r2 and failed every invariant; r1/r2 failed the same four.

## Usage, cost, and timing coverage

- Usage observed on all 12 slots: input tokens 231,970–1,215,461 per slot
  (total ≈ 5.91 M), output tokens 3,039–19,135 per slot (total ≈ 110 k);
  `dropped_aliases: ["cached_input_tokens"]` on every slot.
- Cost: `absent` on all 12 — ChatGPT-account auth does not expose API cost
  (recorded limitation, not a capture failure).
- Execution wall time: 64 s – 420 s per slot, well inside the 30-min bound.
- Model identity: requested `gpt-6-sol` on every slot; resolved identity
  `unobserved` (yuurei does not surface the served model id) — recorded, not
  inferred.
- Isolation: `level1`, `verified: true` on every slot. As documented, this
  covers configuration/environment separation only — same-user filesystem
  visibility remains a recorded residual, not a containment guarantee.

## Credential hygiene

- The bridge copied `~/.codex/auth.json` into each cell at launch and
  scrubbed it on exit: a recursive scan of
  `out/experiments/pilot-12-codex/` finds zero `auth.json`/credentials files.
- `forward_env` was empty; no secret value appears in any record.

## What this batch does and does not support

**Supports:** the pipeline holds end to end under a real frontier model —
seed → isolated write-enabled cell → frozen submission → offline grade →
replay — with attributable records (plan/config digests, per-slot usage,
execution status, yuurei run ids) on all 12 slots. Model outcomes are
informative: `gpt-6-sol` passes completed-run-adoption and
durable-review-state in all 3 reps, fails bound-verification-profile in all
3 (consistently on INV-2/3/4/11 for two reps; a different, more invasive
attempt failed everything), and splits publication-evidence-recovery 2/3.

**Does not support:** any cross-arm claim — frontier-a (claude-code) was
deferred (no Anthropic credential on this host) and this batch measures
only frontier-b. Pass rate is an observation of `gpt-6-sol` under
ChatGPT-account auth with workspace-write permissions, not a capability
ranking; resolved model identity was unobserved. Two ordering caveats,
recorded rather than claimed away: slots ran serially repetition-major
with every case at the same position within a repetition, so slow
environmental drift can correlate with a repetition or a case — and
both r3-only failures (bound-verification-profile's all-invariant miss
and publication-evidence-recovery's single miss) occurred in the final
block. The consistent r1/r2 bound-verification-profile failures argue
the case itself is hard for the model, but the r3 pattern cannot be
fully separated from late-batch drift.

## Follow-ups

- #49 — smoke-report masking remains regex-based; batch notes are
  hand-written against retained records, as was done here.
- frontier-a batch — runs when an Anthropic credential exists; the arm
  block and protocol parameters are frozen to stay comparable.
- The experiment executor that would journal `launched`/`replacement`
  entries still does not exist; slots were executed serially through
  `npm run trial -- --execute` and the ledger lives in
  `out/experiments/pilot-12-codex/batch.log`.
