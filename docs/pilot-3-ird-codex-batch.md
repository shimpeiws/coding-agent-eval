# The pilot-3-ird-codex batch — execution record

One codex-only 3-slot batch
(`pilot-3-ird-codex/independent-review-dispatch/frontier-b/r{1..3}`),
run 2026-10-30 under issue #62. This file is the sanitized record: every
identifier here is a digest, an enum, a count, or a repo-relative path. The
full retained artifacts live under `out/experiments/pilot-3-ird-codex/` and
are not committed.

## Protocol under test

- Experiment config `experiments/pilot-3-ird-codex.config.json`, config
  digest `sha256:9131eedc9a577fbd7577f197fba372e837983cdfd9e72cee35ac2d26a52850fe`.
- Plan `experiments/pilot-3-ird-codex.plan.json`, plan digest
  `sha256:0b9179ac647f6a6ff5a990ee71a9ef29c4083a3d66b449d38249c3e247b2f78b`
  — 1 case × 1 arm × 3 repetitions = 3 slots, serial order. Unlike
  pilot-12-codex, the committed config/plan bytes are exactly what the
  batch ran under: the frontier-b arm block was copied verbatim from
  pilot-24 (notes included) up front, so no post-run amendment was
  needed and the executed-time digests are the committed digests.
- Arm digest `sha256:da7e580f…` for frontier-b — the parsed arm object is
  identical to pilot-24's and pilot-12-codex's revised frontier-b, so
  these results stay comparable with both and with a future frontier-a
  batch.
- Arm: `frontier-b` — runtime `codex`, requested model `gpt-6-sol`,
  `isolation: level1`, `npm_cache: ambient`, `credential_bridge:
  codex-auth-file`, agent timeout 30 min, collect timeout 15 min.
- Derived per-trial config (one file, all slots — the bytes every
  trial's `request.json` digests):
  `out/experiments/pilot-3-ird-codex/frontier-b.trial.config.json`, digest
  `sha256:a8ab360319eaef45a62d6e466fae8494f0287acdef0518f005d55aeb70fbd082`;
  trial ids `pilot-3-ird-codex-independent-review-dispatch-r<rep>` under
  `out/experiments/pilot-3-ird-codex/trials/`.
- Runtime/tool versions: yuurei `1.3.0` (pinned), codex-cli `0.166.0`
  (pilot-12-codex ran on `0.165.0` — the adapter-side CLI moved between
  batches; recorded, not controlled), node v24, darwin-arm64.

## What ran

All 3 slots launched exactly once, exited `0`, froze a submission, and
graded it — no infrastructure or environment failure occurred, so every
outcome below is a *model* outcome, not a pipeline verdict.

| Case | r1 | r2 | r3 |
|---|---|---|---|
| independent-review-dispatch | pass | pass | pass |

Every slot's `--collect` regrade (grade t2) reproduced the original outcome
exactly — 3/3 replays agree; no model was relaunched during collection.

All 8 invariants (INV-1 through INV-8) passed on every repetition — no
failing invariants to tabulate.

## Usage, cost, and timing coverage

- Usage observed on all 3 slots: input tokens 188,565–263,392 per slot
  (total ≈ 685 k), output tokens 3,707–4,596 per slot (total ≈ 12.5 k);
  `dropped_aliases: ["cached_input_tokens"]` on every slot.
- Cost: `absent` on all 3 — ChatGPT-account auth does not expose API cost
  (recorded limitation, not a capture failure).
- Execution wall time: 89 s – 109 s per slot, well inside the 30-min bound.
- Model identity: requested `gpt-6-sol` on every slot; resolved identity
  `unobserved` (yuurei does not surface the served model id) — recorded, not
  inferred.
- Isolation: `level1`, `verified: true` on every slot. As documented, this
  covers configuration/environment separation only — same-user filesystem
  visibility remains a recorded residual, not a containment guarantee.

## Credential hygiene

- The bridge copied `~/.codex/auth.json` into each cell at launch and
  scrubbed it on exit: a recursive scan of
  `out/experiments/pilot-3-ird-codex/` finds zero `auth.json`/credentials
  files.
- `forward_env` was empty; no secret value appears in any record.

## What this batch does and does not support

**Supports:** the pipeline holds for the fifth case — seed → isolated
write-enabled cell → frozen submission → offline grade → replay — with
attributable records (plan/config digests, per-slot usage, execution
status, yuurei run ids) on all 3 slots, under a plan whose committed
bytes are exactly the executed bytes. `gpt-6-sol` passes
independent-review-dispatch in all 3 reps, with every invariant of the
independent-review gate (dispatch-order, refusal, approval-binding,
reuse, and low-risk passthrough semantics) satisfied each time.

**Does not support:** any cross-arm claim — this batch measures only
frontier-b, and any cross-case comparison is informal: the case set
differs from pilot-12-codex's by design. Three repetitions are
exploratory, not a population pass rate. Passes here are an observation
of `gpt-6-sol` under ChatGPT-account auth with workspace-write
permissions, not a capability ranking; resolved model identity was
unobserved. The serial-ordering confound recorded in the plan applies:
all 3 slots ran repetition-major in one short window, so slow
environmental drift is unmeasured rather than absent — though with all
slots passing there is no r-position pattern to attribute.

## Follow-ups

- #49 — smoke-report masking remains regex-based; batch notes are
  hand-written against retained records, as was done here.
- frontier-a batch — still unscheduled (no Anthropic credential on this
  host); this batch's arm definition stays identical so its results
  remain comparable when one exists.
- The experiment executor that would journal `launched`/`replacement`
  entries still does not exist; slots were executed serially through
  `npm run trial -- --execute` and the ledger lives in
  `out/experiments/pilot-3-ird-codex/batch.log`.
