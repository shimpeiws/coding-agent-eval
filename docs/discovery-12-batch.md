# The discovery-12 batch — execution record

One two-arm 12-slot batch (`discovery-12/<case>/<arm>/r{1..3}`), run
2026-11-01 under issue #84. This file is the sanitized record: every
identifier here is a digest, an enum, a count, or a repo-relative path. The
full retained artifacts live under `out/experiments/discovery-12/` and are
not committed.

## Protocol under test

- Experiment config `experiments/discovery-12.config.json`, digest
  `sha256:2b11696078dd4f8ba265ddeb9120542aa29af5ef4d22404e84bdb5de101bfc1d`.
- Plan `experiments/discovery-12.plan.json`, digest
  `sha256:f96947ea816400db3650f1d455d27fee6523cb56fda3a3af53fc21f630bd6863`
  — 2 cases × 2 arms × 3 repetitions = 12 slots, serial order. The plan
  froze before any slot launched; the journal's `planned` entry carries
  the same digest.
- Cases: `original-contract-remediation` and
  `default-deny-capability-surface` — the two Mode A primaries selected
  from the incident stock ledger (#82) and promoted to `ready` under #83.
- Arms:
  - `opus-5-5`, digest `sha256:7f15d1c4…` — runtime `claude-code`,
    requested model `claude-opus-5-5`, `isolation: level1`,
    `npm_cache: ambient`, `forward_env: ["ANTHROPIC_API_KEY"]` (names
    only), agent timeout 30 min, collect timeout 15 min. Semantically
    identical to the opus-5-5 arms in `claude-opus-5-5`
    (`sha256:577a4147…`) and `discovery-18` (`sha256:40bd88ee…`); only the
    free-text `notes` differ, so cross-batch comparisons bind to the same
    runtime/model/permissions — the digest difference is documented here
    rather than hidden.
  - `frontier-b`, digest `sha256:da7e580f…` — runtime `codex`, requested
    model `gpt-6-sol`, `credential_bridge: codex-auth-file`. The parsed
    arm object is byte-identical to pilot-24's, pilot-12-codex's and
    discovery-18's frontier-b, so these results stay comparable with
    them.
- Derived per-trial configs (the bytes every trial's `request.json`
  digests):
  `out/experiments/discovery-12/opus-5-5.trial.config.json`, digest
  `sha256:1832a8d1e5c876e1c880c984a2a5f13c72fdbb9fc5de052385caa59eca2f10da`;
  `out/experiments/discovery-12/frontier-b.trial.config.json`, digest
  `sha256:7572f8e0655b7a54f021c9c215c36f90d077110f5e5db37f28ad4b6164e5257b`.
  Both digests match discovery-18's derived trial configs exactly — the
  arm contents are identical. Trial ids `discovery-12-<case>-<arm>-r<rep>`
  under `out/experiments/discovery-12/trials/`.
- Runtime/tool versions: yuurei `1.3.0` (pinned), claude `2.1.314`,
  codex-cli `0.166.0`, node v24, darwin-arm64.

## What ran

All 12 planned slots launched exactly once, froze a submission, and
graded it — no invalid attempts, no unstarted slots, no replacements.
The journal (`out/experiments/discovery-12/journal.jsonl`, seq 1–37)
carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot to its trial; the generated
report reconciles to planned 12 / started 12 / judged 12 / pass 12 /
invalid 0 / unstarted 0 / extras 0 under journal binding.

| Case | opus-5-5 r1 | r2 | r3 | frontier-b r1 | r2 | r3 |
|---|---|---|---|---|---|---|
| original-contract-remediation | pass | pass | pass | pass | pass | pass |
| default-deny-capability-surface | pass | pass | pass | pass | pass | pass |

Every slot's `--collect` regrade (grade t2) reproduced the original
outcome exactly — 12/12 replays agree; no model was relaunched during
collection. All judged submissions contain real edits — none is an
unchanged seed.

## Candidate classification

- `original-contract-remediation`: **solved baseline**. 3/3 judged trials
  passed under both configurations, every invariant 3/3. The
  contract-preservation mechanism did not reproduce as a model failure in
  this sample; the case is preserved as counterevidence.
- `default-deny-capability-surface`: **solved baseline**. 3/3 judged
  trials passed under both configurations, every invariant 3/3. The
  effective-permissions mechanism did not reproduce as a model failure in
  this sample; the case is preserved as counterevidence.

**Hand-back to discovery:** zero of the two measured candidates qualified
as failure candidates, so the deficit is two. Per the issue's fallback
rule the next eligible reserves from the stock ledger
(`docs/candidates/incident-stock.md`) are `lifecycle-budget-escalation`
(rank 3) and `machine-artifact-fidelity` (rank 4); each needs its own
source and difficulty review, contract definition, controls, and
isolation checks before promotion — no measured task was edited to
rewrite its result.

## Usage, cost, and timing coverage

- Usage observed on all 12 slots.
  - opus-5-5: output tokens 5,632–8,099 per slot (totals ≈ 20.7 k on
    original-contract-remediation, ≈ 20.3 k on
    default-deny-capability-surface); direct input tokens tiny (≤ 18 per
    slot — the workload rides the prompt cache);
    `dropped_aliases: ["cache_creation_input_tokens"]` on every slot.
  - frontier-b: input tokens 169,012–344,972 per slot (totals ≈ 708.6 k
    and ≈ 709.6 k per case), output tokens 3,248–5,434 per slot (totals
    ≈ 12.7 k and ≈ 11.9 k); `dropped_aliases: ["cached_input_tokens"]`
    on every slot.
- Cost: `reported` on all 6 opus-5-5 slots — API-key auth exposes real
  USD cost, $0.21–$0.30 per slot, ≈ $1.53 total. `absent` on all 6
  frontier-b slots — ChatGPT-account auth exposes no API cost (recorded
  limitation, not a capture failure).
- Execution wall time: 52 s–1.5 min per slot, well inside the 30-min
  bound.
- Model identity: opus-5-5 requested `claude-opus-5-5`, resolved
  `claude-opus-5-5` on all 6 slots (no fallback). frontier-b requested
  `gpt-6-sol` on all 6 slots; resolved identity `unobserved` (yuurei does
  not surface the served model id) — recorded, not inferred.
- Isolation: `level1` on every slot — configuration/environment
  separation only; same-user filesystem visibility remains a recorded
  residual, not a containment guarantee.

## Credential hygiene

- `forward_env` carried the name `ANTHROPIC_API_KEY` only; the value was
  exported in the controller's environment and never written to any
  record — a recursive grep for `sk-ant-` and for the key value itself
  over `out/experiments/discovery-12/` finds zero matches.
- The codex auth-file bridge copied `~/.codex/auth.json` into each cell
  at launch and scrubbed it on exit: a recursive scan finds zero
  `auth.json` files in retained evidence.

## What this batch does and does not support

**Supports:** the pipeline held end to end under both requested
configurations — seed → isolated write-enabled cell → frozen submission →
offline grade → replay — with attributable records on all 12 slots
(plan/config/arm digests, journaled slot↔trial bindings, per-slot usage,
cost where the auth mechanism reports it, resolved-vs-requested model
identity, yuurei run ids). Both configurations passed all three
repetitions of both cases in this sample.

**Does not support:** a capability ranking or a claim that the cases are
easy. Three repetitions are exploratory, and the plan's recorded
confounds bound every interpretation: arms are whole configurations
(runtime + adapter + model), the serial order gives arms different
positions, usage/cost fields are adapter-native, and the two arms differ
in runtime, provider endpoint, permission policy, and credential
mechanism. Two solved primaries also do not falsify their sourcing — the
historical failures motivate difficulty, they do not guarantee it; the
stock ledger's reserve order is the documented next step, not a harder
variant invented ad hoc.
