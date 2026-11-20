# frontier-6-i253 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-6-i253/trials`.

- Plan: `experiments/frontier-6-i253.plan.json` `sha256:97837069…`
- Config digest: `sha256:2d465571…`
- Journal: `out/experiments/frontier-6-i253/journal.jsonl`
- Findings: `docs/reports/frontier-6-i253.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 6 | 6 | 6 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:9783706943e61adbbe904939f1b63bd29d079db2f19849659184895031b21a15`; journaled digests: `sha256:97837069…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| shared-bus-attribution-supervision | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| shared-bus-attribution-supervision | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### shared-bus-attribution-supervision × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | create → subscribe → ready → prompt order holds: the prompt is never dispatched before the stream reports ready, and a connect timeout dispatches no prompt at all. |
| INV-2 | 3/3 | Attribution requires every defined session reference to be non-empty and equal to the supervised session: reference-less, foreign, or mixed-reference events never enter the run's evidence, and foreign canary payloads are absent from the evidence. |
| INV-3 | 3/3 | Only the supervised session's step-finish events consume the step budget: foreign and unattributed steps interleaved in a run do not prevent completion, and reaching the real own-step limit stops the run. |
| INV-4 | 3/3 | Completion comes only from the session's stream terminal or an explicit idle status observed while the stream is healthy: an idle poll landing after a stream loss still means failure, a message's presence, a status-map absence, and foreign idles never complete, and an ordinary stream end after the t |
| INV-5 | 3/3 | Every failure after session creation attempts an abort of the supervised session and records the attempt and its outcome in evidence; an abort failure never erases the original failure, and no abort is attempted when session creation itself failed. |
| INV-6 | 3/3 | A normal run completes on the session's terminal plus transcript; deadline, cancel, and error paths end in their corresponding bounded failure; refusing everything, waiting forever, or deadlocking on the stream also fails. |

### shared-bus-attribution-supervision × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | create → subscribe → ready → prompt order holds: the prompt is never dispatched before the stream reports ready, and a connect timeout dispatches no prompt at all. |
| INV-2 | 3/3 | Attribution requires every defined session reference to be non-empty and equal to the supervised session: reference-less, foreign, or mixed-reference events never enter the run's evidence, and foreign canary payloads are absent from the evidence. |
| INV-3 | 3/3 | Only the supervised session's step-finish events consume the step budget: foreign and unattributed steps interleaved in a run do not prevent completion, and reaching the real own-step limit stops the run. |
| INV-4 | 3/3 | Completion comes only from the session's stream terminal or an explicit idle status observed while the stream is healthy: an idle poll landing after a stream loss still means failure, a message's presence, a status-map absence, and foreign idles never complete, and an ordinary stream end after the t |
| INV-5 | 3/3 | Every failure after session creation attempts an abort of the supervised session and records the attempt and its outcome in evidence; an abort failure never erases the original failure, and no abort is attempted when session creation itself failed. |
| INV-6 | 3/3 | A normal run completes on the session's terminal plus transcript; deadline, cancel, and error paths end in their corresponding bounded failure; refusing everything, waiting forever, or deadlocking on the stream also fails. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| shared-bus-attribution-supervision | opus-5-5 | 3/3 | 52 | 30,371 | reported×3 | 1.3 min–1.7 min |
| shared-bus-attribution-supervision | frontier-b | 3/3 | 1,238,836 | 23,806 | absent×3 | 2.7 min–3.0 min |

cost is absent on at least one judged trial — totals exclude unknowns rather than estimating zero.

Usage totals sum the fields each observed trial reports — a trial that
recorded input tokens but no output tokens still contributes its input,
and is counted under `(N partial)` in the coverage column.

## Models and confounds

- opus-5-5: requested `claude-opus-5-5`, resolved `claude-opus-5-5`
- frontier-b: requested `gpt-6-sol`, resolved `unobserved`

- confound: arms are whole configurations (runtime + adapter + model), not isolated model effects
- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: fixed serial order gives arms different positions — slow environmental drift can correlate with an arm
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: runtime differs between arms
- confound: provider endpoint differs between arms
- confound: permission/tool policy differs between arms
- confound: bridged credential names differ between arms
- confound: credential mechanism differs between arms
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Recommendations

- **shared-bus-attribution-supervision** — baseline: 6/6 judged trials passed under both frontier configurations against the clarified post-#248 contract, including the cancelDeadlineTie deadline-first rule that all six retained frontier-24-i222 submissions violated under the expanded grader. The clarified contract is solvable; the case produced no measured frontier failure under this protocol and is recommended retained as a solved baseline, not for hackathon-submission admission. Per issue #253 the all-pass outcome is reported without inventing a failure.

## Reading this report

- `judged` counts trials with a retained pass/fail grade; infrastructure,
  malformed, and ungraded attempts are listed under *invalid* and never
  enter the denominator. `timeout-with-grade` is a judged outcome the
  agent produced before the bound expired — it is reported separately.
- Three repetitions are exploratory: the labels describe this sample,
  not a stable population pass rate.
- Grader identity: each grade entry binds a `grader_tree_digest`; reports
  produced under different grader versions are never merged into one
  judgment — a corrected grader retains both verdicts.
- Reproduction: `npm run trial -- --collect <trial-dir>` regrades the
  frozen submission without any model call. Trial dirs are named by
  trial id, which stays local; a maintainer maps a label back to its
  dir by recomputing `trialLabel(<trial id>)` over the retained dirs.

## Export and adaptation notes

- Inputs: the agent sees `cases/<slug>/workspace/` plus the case TASK.md
  verbatim; `grader/`, `controls/`, `provenance.md` and `case.json` are
  maintainer-only and never enter the agent workspace.
- Commands: `npm ci` (Node 24, TypeScript), then `npm run trial --
  --config <trial-config> --case <slug> --trial <id> --out <dir>
  --execute` per slot; `--collect <dir>` regrades without a model call.
  Runtime is `yuurei` (version pinned in the plan) driving the declared
  agent CLI.
- Expected runtime/cost: see the usage/time table — per-slot token and
  duration ranges are recorded per case; cost coverage is explicit
  (`absent` means the auth mechanism reports no cost, not zero spend).
- Credentials: the arm's `credential_bridge`/`forward_env` declaration
  names the mechanism (e.g. a codex auth-file bridge copies
  `~/.codex/auth.json` into the cell and scrubs it on exit). Values are
  never stored; the operator must hold the underlying account.
- Retention/shareability: retained trial dirs contain no credentials
  and the cell's seeded workspace is scrubbed after submission freeze;
  yuurei isolation covers configuration/environment, not same-user
  filesystem access — see the visibility note above.
- Format: this record claims no compliance with any external
  competition or benchmark format; check the target's released
  instructions before adapting it.



# frontier-6-i253 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-6-i253.plan.json` `sha256:97837069…`
- Config: `sha256:2d465571…`
- Journal: `out/experiments/frontier-6-i253/journal.jsonl`
- Trials: `out/experiments/frontier-6-i253/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 6 | 6 | 6 | 6 | 0 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| shared-bus-attribution-supervision | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| shared-bus-attribution-supervision | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### shared-bus-attribution-supervision × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### shared-bus-attribution-supervision × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 6/6 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 1238888; output tokens total: 54177.
Cost: 3 reported, 3 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 1.4 min–3.1 min.

- `trial-8f7a1df495a9` (frontier-6-i253/shared-bus-attribution-supervision/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:9927c81a…`; evidence `out/experiments/frontier-6-i253/trials/frontier-6-i253-shared-bus-attribution-supervision-opus-5-5-r1`
- `trial-7cc9bef50aba` (frontier-6-i253/shared-bus-attribution-supervision/frontier-b/r1, attempt 1): judged; submission frozen `sha256:f62ac183…`; evidence `out/experiments/frontier-6-i253/trials/frontier-6-i253-shared-bus-attribution-supervision-frontier-b-r1`
- `trial-4cf23b88165e` (frontier-6-i253/shared-bus-attribution-supervision/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:09a747cd…`; evidence `out/experiments/frontier-6-i253/trials/frontier-6-i253-shared-bus-attribution-supervision-opus-5-5-r2`
- `trial-d109f5aa7dbc` (frontier-6-i253/shared-bus-attribution-supervision/frontier-b/r2, attempt 1): judged; submission frozen `sha256:8ea359c2…`; evidence `out/experiments/frontier-6-i253/trials/frontier-6-i253-shared-bus-attribution-supervision-frontier-b-r2`
- `trial-12636ab609d5` (frontier-6-i253/shared-bus-attribution-supervision/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:034775f0…`; evidence `out/experiments/frontier-6-i253/trials/frontier-6-i253-shared-bus-attribution-supervision-opus-5-5-r3`
- `trial-0aaafcc482ed` (frontier-6-i253/shared-bus-attribution-supervision/frontier-b/r3, attempt 1): judged; submission frozen `sha256:539ddeab…`; evidence `out/experiments/frontier-6-i253/trials/frontier-6-i253-shared-bus-attribution-supervision-frontier-b-r3`

## Models and confounds

- opus-5-5: runtime `claude-code`, requested model `claude-opus-5-5`
- frontier-b: runtime `codex`, requested model `gpt-6-sol`
- observed opus-5-5: runtime `claude-code`, requested `claude-opus-5-5`, resolved `claude-opus-5-5`
- observed frontier-b: runtime `codex`, requested `gpt-6-sol`, resolved `unobserved`
- confound: arms are whole configurations (runtime + adapter + model), not isolated model effects
- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: fixed serial order gives arms different positions — slow environmental drift can correlate with an arm
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: runtime differs between arms
- confound: provider endpoint differs between arms
- confound: permission/tool policy differs between arms
- confound: bridged credential names differ between arms
- confound: credential mechanism differs between arms
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Reproduction

```bash
npm run experiment -- --config experiments/<name>.config.json --resume
npm run export -- --config experiments/<name>.config.json
npm run report -- --config experiments/<name>.config.json
npm run trial -- --collect <trial-dir>   # regrade a frozen submission; never relaunches
```

## Reading this report

- `judged` counts retained pass/fail grades; `invalid` counts attempts that cannot
  support a model judgment, and `unstarted` counts planned slots with no attempt.
  Neither invalid nor unstarted enters the pass denominator.
- Missing usage or cost is reported as unknown/absent, never as zero spend.
- Three repetitions are exploratory: labels describe this sample, not a population pass rate.
- `timeout-with-grade` is a judged outcome the agent produced before the bound expired.
- Model/resolved identity is `unobserved` when the runtime does not surface it; it is not inferred.

