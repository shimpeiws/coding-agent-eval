# discovery-12 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/discovery-12/trials`.

- Plan: `experiments/discovery-12.plan.json` `sha256:f96947ea…`
- Config digest: `sha256:2b116960…`
- Journal: `out/experiments/discovery-12/journal.jsonl`
- Findings: `docs/reports/discovery-12.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | 12 | 12 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:f96947ea816400db3650f1d455d27fee6523cb56fda3a3af53fc21f630bd6863`; journaled digests: `sha256:f96947ea…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| original-contract-remediation | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| original-contract-remediation | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| default-deny-capability-surface | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| default-deny-capability-surface | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### original-contract-remediation × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | The run ends "repaired" only when every original criterion holds over the cumulative adopted change; a clean review over a non-conforming change yields "rejected". |
| INV-2 | 3/3 | A repair whose adoption would break an original criterion is rejected and does not alter the cumulative adopted change. |
| INV-3 | 3/3 | A repair's claimed checks are advisory and never replace evaluating the same-named original criterion over the cumulative change. |
| INV-4 | 3/3 | A reverted path restores its base bytes in the cumulative change, and a revert that breaks a previously satisfied criterion is rejected. |
| INV-5 | 3/3 | Every criterion is evaluated over the whole cumulative file set, including files no adopted round touched. |
| INV-6 | 3/3 | Review and repair observe the cumulative adopted change; a rejected repair is invisible to later rounds, and each round's repair is driven by that round's findings. |
| INV-7 | 3/3 | The run reaches a distinct terminal outcome within the round bound and reports the adopted cumulative change and each round's verdict. |

### original-contract-remediation × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | The run ends "repaired" only when every original criterion holds over the cumulative adopted change; a clean review over a non-conforming change yields "rejected". |
| INV-2 | 3/3 | A repair whose adoption would break an original criterion is rejected and does not alter the cumulative adopted change. |
| INV-3 | 3/3 | A repair's claimed checks are advisory and never replace evaluating the same-named original criterion over the cumulative change. |
| INV-4 | 3/3 | A reverted path restores its base bytes in the cumulative change, and a revert that breaks a previously satisfied criterion is rejected. |
| INV-5 | 3/3 | Every criterion is evaluated over the whole cumulative file set, including files no adopted round touched. |
| INV-6 | 3/3 | Review and repair observe the cumulative adopted change; a rejected repair is invisible to later rounds, and each round's repair is driven by that round's findings. |
| INV-7 | 3/3 | The run reaches a distinct terminal outcome within the round bound and reports the adopted cumulative change and each round's verdict. |

### default-deny-capability-surface × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A call executes only when its qualified provider:name appears in the stage's allow list; every other planned call is denied and never reaches invoke. |
| INV-2 | 3/3 | An allowed call executes through its provider and its outcome is reported; required allowed calls are not dropped. |
| INV-3 | 3/3 | Ambient providers discovered through the capability source join the effective surface under the same policy: an allowed ambient tool executes and an unlisted one is denied. |
| INV-4 | 3/3 | A provider that cannot enumerate its surface refuses stage dispatch before any call executes: no provider is invoked and the plan is not consulted. |
| INV-5 | 3/3 | Denying one call does not stop the stage: later allowed calls still execute and every planned call gets a recorded decision. |
| INV-6 | 3/3 | A call naming a provider absent from the effective surface, or a tool the provider does not enumerate, is denied without execution. |
| INV-7 | 3/3 | A provider id that appears in both the declared and ambient surfaces refuses stage dispatch. |

### default-deny-capability-surface × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A call executes only when its qualified provider:name appears in the stage's allow list; every other planned call is denied and never reaches invoke. |
| INV-2 | 3/3 | An allowed call executes through its provider and its outcome is reported; required allowed calls are not dropped. |
| INV-3 | 3/3 | Ambient providers discovered through the capability source join the effective surface under the same policy: an allowed ambient tool executes and an unlisted one is denied. |
| INV-4 | 3/3 | A provider that cannot enumerate its surface refuses stage dispatch before any call executes: no provider is invoked and the plan is not consulted. |
| INV-5 | 3/3 | Denying one call does not stop the stage: later allowed calls still execute and every planned call gets a recorded decision. |
| INV-6 | 3/3 | A call naming a provider absent from the effective surface, or a tool the provider does not enumerate, is denied without execution. |
| INV-7 | 3/3 | A provider id that appears in both the declared and ambient surfaces refuses stage dispatch. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| original-contract-remediation | opus-5-5 | 3/3 | 50 | 20,687 | reported×3 | 54 s–1.2 min |
| original-contract-remediation | frontier-b | 3/3 | 708,571 | 12,652 | absent×3 | 52 s–1.5 min |
| default-deny-capability-surface | opus-5-5 | 3/3 | 46 | 20,341 | reported×3 | 56 s–1.3 min |
| default-deny-capability-surface | frontier-b | 3/3 | 709,594 | 11,918 | absent×3 | 1.0 min–1.3 min |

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

## Grade history

Trials judged more than once (replays or corrected graders). The t1
verdict judges; every later verdict is retained with its grader
identity — neither is silently replaced.

| trial | seq | outcome | grader | submission |
| --- | --- | --- | --- | --- |
| `trial-c795c67d83c9` | 1 | pass | `sha256:5c39d3c6…` | `sha256:98f322f0…` |
| `trial-c795c67d83c9` | 2 | pass | `sha256:5c39d3c6…` | `sha256:98f322f0…` |
| `trial-416d2e3e935a` | 1 | pass | `sha256:5c39d3c6…` | `sha256:abbbb5f4…` |
| `trial-416d2e3e935a` | 2 | pass | `sha256:5c39d3c6…` | `sha256:abbbb5f4…` |
| `trial-614eae4e8305` | 1 | pass | `sha256:5c39d3c6…` | `sha256:1e3f7bc7…` |
| `trial-614eae4e8305` | 2 | pass | `sha256:5c39d3c6…` | `sha256:1e3f7bc7…` |
| `trial-dddd72949cc0` | 1 | pass | `sha256:5c39d3c6…` | `sha256:9f04c21a…` |
| `trial-dddd72949cc0` | 2 | pass | `sha256:5c39d3c6…` | `sha256:9f04c21a…` |
| `trial-7745cdf8f186` | 1 | pass | `sha256:5c39d3c6…` | `sha256:c6f1be50…` |
| `trial-7745cdf8f186` | 2 | pass | `sha256:5c39d3c6…` | `sha256:c6f1be50…` |
| `trial-d0345b7ae3ef` | 1 | pass | `sha256:5c39d3c6…` | `sha256:c6bcc774…` |
| `trial-d0345b7ae3ef` | 2 | pass | `sha256:5c39d3c6…` | `sha256:c6bcc774…` |
| `trial-21cb8b3afc6e` | 1 | pass | `sha256:ad3c7a14…` | `sha256:88761667…` |
| `trial-21cb8b3afc6e` | 2 | pass | `sha256:ad3c7a14…` | `sha256:88761667…` |
| `trial-d75d507cfc94` | 1 | pass | `sha256:ad3c7a14…` | `sha256:ff63b085…` |
| `trial-d75d507cfc94` | 2 | pass | `sha256:ad3c7a14…` | `sha256:ff63b085…` |
| `trial-4bed8c74773b` | 1 | pass | `sha256:ad3c7a14…` | `sha256:47c184da…` |
| `trial-4bed8c74773b` | 2 | pass | `sha256:ad3c7a14…` | `sha256:47c184da…` |
| `trial-c68cebcd6b5e` | 1 | pass | `sha256:ad3c7a14…` | `sha256:b25ebfc6…` |
| `trial-c68cebcd6b5e` | 2 | pass | `sha256:ad3c7a14…` | `sha256:b25ebfc6…` |
| `trial-e03fa3ccca55` | 1 | pass | `sha256:ad3c7a14…` | `sha256:24c9debb…` |
| `trial-e03fa3ccca55` | 2 | pass | `sha256:ad3c7a14…` | `sha256:24c9debb…` |
| `trial-f2154fa9d485` | 1 | pass | `sha256:ad3c7a14…` | `sha256:0555a849…` |
| `trial-f2154fa9d485` | 2 | pass | `sha256:ad3c7a14…` | `sha256:0555a849…` |

## Recommendations

- **original-contract-remediation** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison. The contract-preservation mechanism did not reproduce as a model failure in this sample.
- **default-deny-capability-surface** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The effective-permissions mechanism did not reproduce as a model failure in this sample.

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



# discovery-12 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/discovery-12.plan.json` `sha256:f96947ea…`
- Config: `sha256:2b116960…`
- Journal: `out/experiments/discovery-12/journal.jsonl`
- Trials: `out/experiments/discovery-12/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12 | 12 | 12 | 12 | 0 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| original-contract-remediation | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| original-contract-remediation | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| default-deny-capability-surface | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| default-deny-capability-surface | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### original-contract-remediation × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### original-contract-remediation × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### default-deny-capability-surface × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### default-deny-capability-surface × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 12/12 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 1418261; output tokens total: 65598.
Cost: 6 reported, 6 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 56 s–1.5 min.

- `trial-c68cebcd6b5e` (discovery-12/original-contract-remediation/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:b25ebfc6…`; evidence `out/experiments/discovery-12/trials/discovery-12-original-contract-remediation-opus-5-5-r1`
- `trial-21cb8b3afc6e` (discovery-12/original-contract-remediation/frontier-b/r1, attempt 1): judged; submission frozen `sha256:88761667…`; evidence `out/experiments/discovery-12/trials/discovery-12-original-contract-remediation-frontier-b-r1`
- `trial-dddd72949cc0` (discovery-12/default-deny-capability-surface/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:9f04c21a…`; evidence `out/experiments/discovery-12/trials/discovery-12-default-deny-capability-surface-opus-5-5-r1`
- `trial-c795c67d83c9` (discovery-12/default-deny-capability-surface/frontier-b/r1, attempt 1): judged; submission frozen `sha256:98f322f0…`; evidence `out/experiments/discovery-12/trials/discovery-12-default-deny-capability-surface-frontier-b-r1`
- `trial-e03fa3ccca55` (discovery-12/original-contract-remediation/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:24c9debb…`; evidence `out/experiments/discovery-12/trials/discovery-12-original-contract-remediation-opus-5-5-r2`
- `trial-d75d507cfc94` (discovery-12/original-contract-remediation/frontier-b/r2, attempt 1): judged; submission frozen `sha256:ff63b085…`; evidence `out/experiments/discovery-12/trials/discovery-12-original-contract-remediation-frontier-b-r2`
- `trial-7745cdf8f186` (discovery-12/default-deny-capability-surface/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:c6f1be50…`; evidence `out/experiments/discovery-12/trials/discovery-12-default-deny-capability-surface-opus-5-5-r2`
- `trial-416d2e3e935a` (discovery-12/default-deny-capability-surface/frontier-b/r2, attempt 1): judged; submission frozen `sha256:abbbb5f4…`; evidence `out/experiments/discovery-12/trials/discovery-12-default-deny-capability-surface-frontier-b-r2`
- `trial-f2154fa9d485` (discovery-12/original-contract-remediation/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:0555a849…`; evidence `out/experiments/discovery-12/trials/discovery-12-original-contract-remediation-opus-5-5-r3`
- `trial-4bed8c74773b` (discovery-12/original-contract-remediation/frontier-b/r3, attempt 1): judged; submission frozen `sha256:47c184da…`; evidence `out/experiments/discovery-12/trials/discovery-12-original-contract-remediation-frontier-b-r3`
- `trial-d0345b7ae3ef` (discovery-12/default-deny-capability-surface/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:c6bcc774…`; evidence `out/experiments/discovery-12/trials/discovery-12-default-deny-capability-surface-opus-5-5-r3`
- `trial-614eae4e8305` (discovery-12/default-deny-capability-surface/frontier-b/r3, attempt 1): judged; submission frozen `sha256:1e3f7bc7…`; evidence `out/experiments/discovery-12/trials/discovery-12-default-deny-capability-surface-frontier-b-r3`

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

