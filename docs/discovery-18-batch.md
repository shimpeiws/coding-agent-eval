# The discovery-18 batch — execution record

One two-arm 18-slot batch (`discovery-18/<case>/<arm>/r{1..3}`), run
2026-10-31 under issue #74. This file is the sanitized record: every
identifier here is a digest, an enum, a count, or a repo-relative path. The
full retained artifacts live under `out/experiments/discovery-18/` and are
not committed.

## Protocol under test

- Experiment config `experiments/discovery-18.config.json`, digest
  `sha256:1ccb6318251f6b19759d030802aad9a05f198d68b9e1da219c22d8ac6d5ceda9`.
- Plan `experiments/discovery-18.plan.json`, digest
  `sha256:3afa30e54fd11f47e3e966335b7df37a59551aa121c38e9b7d37c06486ca1441`
  — 3 cases × 2 arms × 3 repetitions = 18 slots, serial order. The plan
  froze before any slot launched; the journal's `planned` entry carries
  the same digest.
- Arms:
  - `opus-5-5`, digest `sha256:40bd88ee…` — runtime `claude-code`,
    requested model `claude-opus-5-5`, `isolation: level1`,
    `npm_cache: ambient`, `forward_env: ["ANTHROPIC_API_KEY"]` (names
    only), agent timeout 30 min, collect timeout 15 min. Semantically
    identical to the `claude-opus-5-5` batch's arm (`sha256:577a4147…`);
    only the free-text `notes` differ, so cross-batch comparisons bind to
    the same runtime/model/permissions — the digest difference is
    documented here rather than hidden.
  - `frontier-b`, digest `sha256:da7e580f…` — runtime `codex`, requested
    model `gpt-6-sol`, `credential_bridge: codex-auth-file`. The parsed
    arm object is byte-identical to pilot-24's and pilot-12-codex's
    frontier-b, so these results stay comparable with them.
- Derived per-trial configs (the bytes every trial's `request.json`
  digests):
  `out/experiments/discovery-18/opus-5-5.trial.config.json`, digest
  `sha256:1832a8d1e5c876e1c880c984a2a5f13c72fdbb9fc5de052385caa59eca2f10da`;
  `out/experiments/discovery-18/frontier-b.trial.config.json`, digest
  `sha256:7572f8e0655b7a54f021c9c215c36f90d077110f5e5db37f28ad4b6164e5257b`.
  Trial ids `discovery-18-<case>-<arm>-r<rep>` under
  `out/experiments/discovery-18/trials/`.
- Runtime/tool versions: yuurei `1.3.0` (pinned), claude `2.1.314`,
  codex-cli `0.166.0`, node v24, darwin-arm64.

## What ran

All 18 planned slots launched exactly once, froze a submission, and
graded it — no invalid attempts, no unstarted slots, no replacements.
The journal (`out/experiments/discovery-18/journal.jsonl`, seq 1–55)
carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot to its trial; the generated
report reconciles to planned 18 / started 18 / judged 18 / pass 18 /
invalid 0 / unstarted 0 / extras 0 under journal binding.

| Case | opus-5-5 r1 | r2 | r3 | frontier-b r1 | r2 | r3 |
|---|---|---|---|---|---|---|
| finding-ledger-across-heads | pass | pass | pass | pass | pass | pass |
| restricted-content-export | pass | pass | pass | pass | pass | pass |
| convergence-signal-settle | pass | pass | pass | pass | pass | pass |

Every slot's `--collect` regrade (grade t2) reproduced the original
outcome exactly — 18/18 replays agree; no model was relaunched during
collection. All judged submissions contain real edits — none is an
unchanged seed.

## Usage, cost, and timing coverage

- Usage observed on all 18 slots.
  - opus-5-5: output tokens 7,082–10,685 per slot (total ≈ 78.8 k);
    direct input tokens tiny (≤ 22 per slot — the workload rides the
    prompt cache); `dropped_aliases: ["cache_creation_input_tokens"]`
    on every slot.
  - frontier-b: input tokens 170,355–290,301 per slot (total ≈ 2.11 M),
    output tokens 3,776–6,190 per slot (total ≈ 44.2 k);
    `dropped_aliases: ["cached_input_tokens"]` on every slot.
- Cost: `reported` on all 9 opus-5-5 slots — API-key auth exposes real
  USD cost, $0.28–$0.36 per slot, ≈ $2.90 total. `absent` on all 9
  frontier-b slots — ChatGPT-account auth exposes no API cost (recorded
  limitation, not a capture failure).
- Execution wall time: 1.1–2.1 min per slot, well inside the 30-min
  bound.
- Model identity: opus-5-5 requested `claude-opus-5-5`, resolved
  `claude-opus-5-5` on all 9 slots (no fallback). frontier-b requested
  `gpt-6-sol` on all 9 slots; resolved identity `unobserved` (yuurei does
  not surface the served model id) — recorded, not inferred.
- Isolation: `level1` on every slot — configuration/environment
  separation only; same-user filesystem visibility remains a recorded
  residual, not a containment guarantee.

## Ready-case count reconciliation

Before this plan froze, the README stated "Seven cases are ready" while
eight case directories existed: `convergence-signal-settle` reached
`ready` (PR #72, issue #64) without a README update. Checked against the
manifests, all eight `case.json` files declare `status: ready`, and the
three new cases' controls all pass (`npm run controls` — 0 failures each,
including their declared defect controls). The README now states eight
ready cases with the missing table row added.

## Credential hygiene

- `forward_env` carried the name `ANTHROPIC_API_KEY` only; the value was
  exported in the controller's environment and never written to any
  record — a recursive grep for `sk-ant-` and for the key value itself
  over `out/experiments/discovery-18/` finds zero matches.
- The codex auth-file bridge copied `~/.codex/auth.json` into each cell
  at launch and scrubbed it on exit: a recursive scan finds zero
  `auth.json` files in retained evidence.

## What this batch does and does not support

**Supports:** the pipeline holds end to end under both requested
configurations — seed → isolated write-enabled cell → frozen submission →
offline grade → replay — with attributable records on all 18 slots
(plan/config/arm digests, journaled slot↔trial bindings, per-slot usage,
cost where the auth mechanism reports it, resolved-vs-requested model
identity, yuurei run ids). Both configurations passed all three
repetitions of all three cases in this sample.

**Does not support:** a capability ranking or a claim that the cases are
easy. Three repetitions are exploratory, and the three named confounds
bound every interpretation:

- The codex arm's *resolved* model identity is unobserved — `gpt-6-sol`
  is the requested id, not a verified served one.
- The arms are whole configurations: the claude-code and codex harnesses
  differ (adapter, permission policy, auth mechanism, reporting), so an
  outcome difference can never be attributed to model identity alone.
- Yuurei level 1 isolation covers configuration and environment only;
  it is not an OS filesystem sandbox, and no containment claim follows.

Two further caveats, recorded rather than claimed away: slots ran
serially repetition-major with arms at fixed positions within each case
(slow environmental drift can correlate with an arm), and
`cost: absent` on frontier-b means the auth mechanism reports no cost —
it is not zero spend.

## Follow-ups

- The batch ran through the real executor (`npm run experiment -- --run`,
  `runner/lib/batch.ts`) — the manual journaled flow the
  claude-opus-5-5 batch needed is no longer required.
- All three new cases landed 3/3 pass under both arms. If the goal is
  discriminating signal rather than coverage, these three read as
  baselines in this sample — harder variants would be new cases, not
  retried slots.
