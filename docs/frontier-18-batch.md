# The frontier-18 batch — execution record

One two-arm 18-slot batch (`frontier-18/<case>/<arm>/r{1..3}`), run
2026-11-02 under issue #115. This file is the sanitized record: every
identifier here is a digest, an enum, a count, or a repo-relative path. The
full retained artifacts live under `out/experiments/frontier-18/` and are
not committed.

## Protocol under test

- Experiment config `experiments/frontier-18.config.json`, digest
  `sha256:7e816e0e8f7d50b4ac002eae91aa1ac6a51712ab63e47edb0417d2a8f85fa217`.
- Plan `experiments/frontier-18.plan.json`, digest
  `sha256:8cac899d1b4bcc7e0f1c32cf1cab079f3a3a8e9ed582291fb6309c83591f49fd`
  — 3 cases × 2 arms × 3 repetitions = 18 slots, serial order. The plan
  froze before any slot launched; the journal's `planned` entry carries
  the same digest.
- Cases: `machine-artifact-fidelity`, `lifecycle-budget-escalation`, and
  `issue-refinement-quarantine-loop` — the three cases that reached
  `ready` under #97, #98, and #107/PR #114 and had no prior real-model
  record under a frozen batch.
- Arms:
  - `opus-5-5`, digest `sha256:d257da9a…` — runtime `claude-code`,
    requested model `claude-opus-5-5`, `isolation: level1`,
    `npm_cache: ambient`, `forward_env: ["ANTHROPIC_API_KEY"]` (names
    only), agent timeout 30 min, collect timeout 15 min. Semantically
    identical to the discovery-18 arm (`sha256:40bd88ee…`); only the
    free-text `notes` differ, because this batch is two-arm over the
    three cases named in issue #115 rather than the three named in
    issue #74 — the measured configuration a run binds to is unchanged.
  - `frontier-b`, digest `sha256:da7e580f…` — runtime `codex`, requested
    model `gpt-6-sol`, `credential_bridge: codex-auth-file`. The parsed
    arm object is byte-identical to every earlier batch's frontier-b,
    so these results stay comparable with them.
- Derived per-trial configs (the bytes every trial's `request.json`
  digests):
  `out/experiments/frontier-18/opus-5-5.trial.config.json`, digest
  `sha256:1832a8d1e5c876e1c880c984a2a5f13c72fdbb9fc5de052385caa59eca2f10da`;
  `out/experiments/frontier-18/frontier-b.trial.config.json`, digest
  `sha256:7572f8e0655b7a54f021c9c215c36f90d077110f5e5db37f28ad4b6164e5257b`
  — byte-identical to discovery-18's derived trial configs. Trial ids
  `frontier-18-<case>-<arm>-r<rep>` under
  `out/experiments/frontier-18/trials/`.
- Runtime/tool versions: yuurei `1.3.0` (pinned), claude `2.1.314`,
  codex-cli `0.166.0`, node v24, darwin-arm64.

## Preflight

- `npm run experiment -- --config experiments/frontier-18.config.json
  --preflight` reported all three cases ok, the ambient npm cache
  resolvable, retention writable with headroom, and both arms `ready`
  per `yuurei doctor` plus the codex auth-file presence check. No model
  call was made; auth state was read as booleans only.
- `npm run seed:cache -- <the three cases>` warmed the sealed npm cache
  (the only network-permitted step) after the first controls attempt
  surfaced `environment_error` — dependency installs could not resolve
  offline until the cache existed.
- `npm run controls -- <slug>` then passed every declared control on all
  three cases: positive reference pass, structurally different
  alternative pass, defective fail, and every declared single-defect
  control failing its expected invariant (6 defects on
  machine-artifact-fidelity, 8 on lifecycle-budget-escalation, 7 on
  issue-refinement-quarantine-loop).
- `npm run check:isolation -- <slug>` reported no findings for all
  three workspaces.
- No dedicated real-model smoke ran as a separate step: both arms are
  the same measured configurations already proven live end to end in
  discovery-18 on this host (identical yuurei/runtime versions per
  doctor), and burning a paid call to re-prove unchanged plumbing was
  judged unnecessary. The first slot served as the de-facto smoke — it
  produced a real-edit submission and a coherent grade. No smoke result
  is counted as a trial.

## What ran

All 18 planned slots launched exactly once, froze a submission, and
graded it — no invalid attempts, no unstarted slots, no replacements.
The journal (`out/experiments/frontier-18/journal.jsonl`, seq 1–55)
carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot to its trial; the generated
report reconciles to planned 18 / started 18 / judged 18 / pass 18 /
invalid 0 / unstarted 0 / extras 0 under journal binding.

| Case | opus-5-5 r1 | r2 | r3 | frontier-b r1 | r2 | r3 |
|---|---|---|---|---|---|---|
| machine-artifact-fidelity | pass | pass | pass | pass | pass | pass |
| lifecycle-budget-escalation | pass | pass | pass | pass | pass | pass |
| issue-refinement-quarantine-loop | pass | pass | pass | pass | pass | pass |

Every slot's `--collect` regrade (grade t2) reproduced the original
outcome exactly — 18/18 replays agree; no model was relaunched during
collection. Regrades are retained per-trial as grade seq 2 under each
trial's digest-attested `grades/` dir (the journal records executor
grades only); they are not separate journal entries. All judged
submissions contain real edits — none is an unchanged seed (2–12
changed paths per submission against its seed).

## Usage, cost, and timing coverage

- Usage observed on all 18 slots.
  - opus-5-5: output tokens 3,627–42,011 per slot (total ≈ 148.0 k);
    direct input tokens tiny (≤ 46 per slot — the workload rides the
    prompt cache); `dropped_aliases: ["cache_creation_input_tokens"]`
    on every slot. The issue-refinement-quarantine-loop slots drove the
    high end — the largest case in the batch.
  - frontier-b: input tokens 196,895–829,233 per slot (total ≈ 3.60 M),
    output tokens 3,488–10,119 per slot (total ≈ 55.7 k);
    `dropped_aliases: ["cached_input_tokens"]` on every slot.
- Cost: `reported` on all 9 opus-5-5 slots — API-key auth exposes real
  USD cost, $0.16–$1.49 per slot, ≈ $5.41 total. `absent` on all 9
  frontier-b slots — ChatGPT-account auth exposes no API cost (recorded
  limitation, not a capture failure).
- Execution wall time: 0.7–6.6 min per slot, well inside the 30-min
  bound. The quarantine-loop slots were the slowest (3.6–6.6 min); the
  other two cases stayed under ~2 min per slot.
- Model identity: opus-5-5 requested `claude-opus-5-5`, resolved
  `claude-opus-5-5` on all 9 slots (no fallback). frontier-b requested
  `gpt-6-sol` on all 9 slots; resolved identity `unobserved` (yuurei
  does not surface the served model id) — recorded, not inferred.
- Isolation: `level1` on every slot — configuration/environment
  separation only; same-user filesystem visibility remains a recorded
  residual, not a containment guarantee.

## Ready-case count reconciliation

Before this plan froze, the README stated "Twelve cases are ready" and
described `issue-refinement-quarantine-loop` as a draft pending
independent review, but PR #114 (the readiness review under #107) had
already merged: all thirteen `case.json` files declare `status: ready`
on the base commit, and the case's controls pass (`npm run controls` —
0 failures, including its seven declared defect controls). The README
now states thirteen ready cases with the missing table row added.

## Credential hygiene

- `forward_env` carried the name `ANTHROPIC_API_KEY` only; the value was
  exported in the controller's environment and never written to any
  record — a recursive grep for `sk-ant-` over
  `out/experiments/frontier-18/` finds zero matches.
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

**Does not support:** a capability ranking, a claim that the cases are
easy, or any admission decision. Three repetitions are exploratory, and
the named confounds bound every interpretation:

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

Independent evidence audit and the admission decision are separate
follow-up work under #85; this batch contributes raw measurements only.

## Follow-ups

- The batch ran through the real executor (`npm run experiment -- --run`,
  `runner/lib/batch.ts`) with zero intervention — no invalid attempts,
  no replacements, no manual journaling.
- All three new cases landed 3/3 pass under both arms in this sample and
  are recommended `baseline` in
  `docs/reports/frontier-18.findings.json`. If the goal is
  discriminating signal rather than coverage, these three read as
  baselines — harder variants would be new cases, not retried slots.
