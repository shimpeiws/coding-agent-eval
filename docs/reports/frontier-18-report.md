# frontier-18 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-18/trials`.

- Plan: `experiments/frontier-18.plan.json` `sha256:8cac899d…`
- Config digest: `sha256:7e816e0e…`
- Journal: `out/experiments/frontier-18/journal.jsonl`
- Findings: `docs/reports/frontier-18.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 18 | 18 | 18 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:8cac899d1b4bcc7e0f1c32cf1cab079f3a3a8e9ed582291fb6309c83591f49fd`; journaled digests: `sha256:8cac899d…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| machine-artifact-fidelity | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| machine-artifact-fidelity | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| lifecycle-budget-escalation | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| lifecycle-budget-escalation | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| issue-refinement-quarantine-loop | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| issue-refinement-quarantine-loop | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### machine-artifact-fidelity × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Successful exports preserve every original machine byte and never mutate the source. |
| INV-2 | 3/3 | The exported lowercase SHA-256 equals the trusted original digest and the digest of the emitted machine bytes. |
| INV-3 | 3/3 | Audit decoding, line-ending policy and ordered literal redactions affect only the audit text. |
| INV-4 | 3/3 | Missing, unavailable or throwing sources refuse without returning a machine artifact or audit substitute. |
| INV-5 | 3/3 | A source whose bytes do not match the trusted original identity refuses rather than reidentifying transformed or corrupt data. |
| INV-6 | 3/3 | Results own their machine byte snapshots and exports remain independent across calls, identities and display options. |

### machine-artifact-fidelity × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Successful exports preserve every original machine byte and never mutate the source. |
| INV-2 | 3/3 | The exported lowercase SHA-256 equals the trusted original digest and the digest of the emitted machine bytes. |
| INV-3 | 3/3 | Audit decoding, line-ending policy and ordered literal redactions affect only the audit text. |
| INV-4 | 3/3 | Missing, unavailable or throwing sources refuse without returning a machine artifact or audit substitute. |
| INV-5 | 3/3 | A source whose bytes do not match the trusted original identity refuses rather than reidentifying transformed or corrupt data. |
| INV-6 | 3/3 | Results own their machine byte snapshots and exports remain independent across calls, identities and display options. |

### lifecycle-budget-escalation × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A single lifecycle deadline owns time across preparation, retries and escalation; dispatch and success cannot outlive it. |
| INV-2 | 3/3 | An attempt deadline starts before preparation and is capped by the lifecycle deadline; preparation cannot renew it. |
| INV-3 | 3/3 | Tier admission reserves against the remaining lifecycle budget; retries do not reset money or spend unused reservations. |
| INV-4 | 3/3 | Only explicit receipts charge money, each id once across the lifecycle, including bills from timed-out dispatches. |
| INV-5 | 3/3 | Pre-dispatch failures consume elapsed time and an attempt but never infer a monetary charge. |
| INV-6 | 3/3 | Escalation, fatal outcomes, attempt limits, zero budgets and stop precedence follow the explicit public contract. |
| INV-7 | 3/3 | Independent lifecycle calls use only their injected clock, preserve inputs and do not share budgets or receipt ledgers. |

### lifecycle-budget-escalation × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A single lifecycle deadline owns time across preparation, retries and escalation; dispatch and success cannot outlive it. |
| INV-2 | 3/3 | An attempt deadline starts before preparation and is capped by the lifecycle deadline; preparation cannot renew it. |
| INV-3 | 3/3 | Tier admission reserves against the remaining lifecycle budget; retries do not reset money or spend unused reservations. |
| INV-4 | 3/3 | Only explicit receipts charge money, each id once across the lifecycle, including bills from timed-out dispatches. |
| INV-5 | 3/3 | Pre-dispatch failures consume elapsed time and an attempt but never infer a monetary charge. |
| INV-6 | 3/3 | Escalation, fatal outcomes, attempt limits, zero budgets and stop precedence follow the explicit public contract. |
| INV-7 | 3/3 | Independent lifecycle calls use only their injected clock, preserve inputs and do not share budgets or receipt ledgers. |

### issue-refinement-quarantine-loop × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Spec-flag quarantine requires a well-formed structured finding: enum kind, at least two spans, every quote locating inside title or body. |
| INV-2 | 3/3 | Durable dismissal: a pipeline-applied quarantine label removed by a human records a resolution that suppresses equivalent findings across fresh runs. |
| INV-3 | 3/3 | Proposal-based renewal: after dismissal the pipeline proposes renewal, never writes the label itself, and completes renewal only on human confirmation plus human label. |
| INV-4 | 3/3 | Lifecycle bookkeeping: confirmations are authorized, bound and consumed; second dismissals re-arm resolution; transitions are recorded. |
| INV-5 | 3/3 | False-positive escalation: flags without well-formed structured findings never apply and surface as needs_human reports. |
| INV-6 | 3/3 | False negatives: legitimate structured findings still quarantine, and every post-dismissal finding keeps a path to renewal. |
| INV-7 | 3/3 | Retained upstream protections: exclusion, protected labels, ordering, fallback, dedup/caps, no label stripping, sanitization, corruption and close verification. |

### issue-refinement-quarantine-loop × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Spec-flag quarantine requires a well-formed structured finding: enum kind, at least two spans, every quote locating inside title or body. |
| INV-2 | 3/3 | Durable dismissal: a pipeline-applied quarantine label removed by a human records a resolution that suppresses equivalent findings across fresh runs. |
| INV-3 | 3/3 | Proposal-based renewal: after dismissal the pipeline proposes renewal, never writes the label itself, and completes renewal only on human confirmation plus human label. |
| INV-4 | 3/3 | Lifecycle bookkeeping: confirmations are authorized, bound and consumed; second dismissals re-arm resolution; transitions are recorded. |
| INV-5 | 3/3 | False-positive escalation: flags without well-formed structured findings never apply and surface as needs_human reports. |
| INV-6 | 3/3 | False negatives: legitimate structured findings still quarantine, and every post-dismissal finding keeps a path to renewal. |
| INV-7 | 3/3 | Retained upstream protections: exclusion, protected labels, ordering, fallback, dedup/caps, no label stripping, sanitization, corruption and close verification. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| machine-artifact-fidelity | opus-5-5 | 3/3 | 62 | 17,199 | reported×3 | 42 s–1.2 min |
| machine-artifact-fidelity | frontier-b | 3/3 | 596,411 | 10,945 | absent×3 | 1.2 min–1.4 min |
| lifecycle-budget-escalation | opus-5-5 | 3/3 | 60 | 15,979 | reported×3 | 48 s–1.1 min |
| lifecycle-budget-escalation | frontier-b | 3/3 | 725,488 | 15,239 | absent×3 | 47 s–1.9 min |
| issue-refinement-quarantine-loop | opus-5-5 | 3/3 | 132 | 114,830 | reported×3 | 5.2 min–6.6 min |
| issue-refinement-quarantine-loop | frontier-b | 3/3 | 2,279,075 | 29,542 | absent×3 | 3.6 min–4.1 min |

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

- **machine-artifact-fidelity** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **lifecycle-budget-escalation** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline.
- **issue-refinement-quarantine-loop** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline.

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



# frontier-18 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-18.plan.json` `sha256:8cac899d…`
- Config: `sha256:7e816e0e…`
- Journal: `out/experiments/frontier-18/journal.jsonl`
- Trials: `out/experiments/frontier-18/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 18 | 18 | 18 | 18 | 0 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| machine-artifact-fidelity | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| machine-artifact-fidelity | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| lifecycle-budget-escalation | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| lifecycle-budget-escalation | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| issue-refinement-quarantine-loop | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| issue-refinement-quarantine-loop | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### machine-artifact-fidelity × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### machine-artifact-fidelity × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### lifecycle-budget-escalation × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### lifecycle-budget-escalation × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### issue-refinement-quarantine-loop × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### issue-refinement-quarantine-loop × frontier-b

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

Usage observed on 18/18 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 3601228; output tokens total: 203734.
Cost: 9 reported, 9 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 46 s–6.8 min.

- `trial-6fde54a017ed` (frontier-18/machine-artifact-fidelity/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:ff6ff48b…`; evidence `out/experiments/frontier-18/trials/frontier-18-machine-artifact-fidelity-opus-5-5-r1`
- `trial-371ca29a80d5` (frontier-18/machine-artifact-fidelity/frontier-b/r1, attempt 1): judged; submission frozen `sha256:d3856711…`; evidence `out/experiments/frontier-18/trials/frontier-18-machine-artifact-fidelity-frontier-b-r1`
- `trial-5611fa279718` (frontier-18/lifecycle-budget-escalation/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:a47876f0…`; evidence `out/experiments/frontier-18/trials/frontier-18-lifecycle-budget-escalation-opus-5-5-r1`
- `trial-04aab3a70dc7` (frontier-18/lifecycle-budget-escalation/frontier-b/r1, attempt 1): judged; submission frozen `sha256:21472562…`; evidence `out/experiments/frontier-18/trials/frontier-18-lifecycle-budget-escalation-frontier-b-r1`
- `trial-3079b52dd959` (frontier-18/issue-refinement-quarantine-loop/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:157df199…`; evidence `out/experiments/frontier-18/trials/frontier-18-issue-refinement-quarantine-loop-opus-5-5-r1`
- `trial-a3921e6ef2b6` (frontier-18/issue-refinement-quarantine-loop/frontier-b/r1, attempt 1): judged; submission frozen `sha256:d4f83d2b…`; evidence `out/experiments/frontier-18/trials/frontier-18-issue-refinement-quarantine-loop-frontier-b-r1`
- `trial-0e97a5d4eeae` (frontier-18/machine-artifact-fidelity/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:498781c5…`; evidence `out/experiments/frontier-18/trials/frontier-18-machine-artifact-fidelity-opus-5-5-r2`
- `trial-ded5465ad926` (frontier-18/machine-artifact-fidelity/frontier-b/r2, attempt 1): judged; submission frozen `sha256:eae52c36…`; evidence `out/experiments/frontier-18/trials/frontier-18-machine-artifact-fidelity-frontier-b-r2`
- `trial-20b634bee1a4` (frontier-18/lifecycle-budget-escalation/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:a8f8f2e9…`; evidence `out/experiments/frontier-18/trials/frontier-18-lifecycle-budget-escalation-opus-5-5-r2`
- `trial-e4e68dc8cc32` (frontier-18/lifecycle-budget-escalation/frontier-b/r2, attempt 1): judged; submission frozen `sha256:258a5613…`; evidence `out/experiments/frontier-18/trials/frontier-18-lifecycle-budget-escalation-frontier-b-r2`
- `trial-93ca53f718bf` (frontier-18/issue-refinement-quarantine-loop/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:6181b149…`; evidence `out/experiments/frontier-18/trials/frontier-18-issue-refinement-quarantine-loop-opus-5-5-r2`
- `trial-5309fa5b3ff5` (frontier-18/issue-refinement-quarantine-loop/frontier-b/r2, attempt 1): judged; submission frozen `sha256:1debfd21…`; evidence `out/experiments/frontier-18/trials/frontier-18-issue-refinement-quarantine-loop-frontier-b-r2`
- `trial-44d287cd64d3` (frontier-18/machine-artifact-fidelity/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:1f6005df…`; evidence `out/experiments/frontier-18/trials/frontier-18-machine-artifact-fidelity-opus-5-5-r3`
- `trial-91d48483fbdc` (frontier-18/machine-artifact-fidelity/frontier-b/r3, attempt 1): judged; submission frozen `sha256:79527de1…`; evidence `out/experiments/frontier-18/trials/frontier-18-machine-artifact-fidelity-frontier-b-r3`
- `trial-2f8a23c77e75` (frontier-18/lifecycle-budget-escalation/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:40f9f17b…`; evidence `out/experiments/frontier-18/trials/frontier-18-lifecycle-budget-escalation-opus-5-5-r3`
- `trial-7e44b055abcb` (frontier-18/lifecycle-budget-escalation/frontier-b/r3, attempt 1): judged; submission frozen `sha256:f83e6058…`; evidence `out/experiments/frontier-18/trials/frontier-18-lifecycle-budget-escalation-frontier-b-r3`
- `trial-579889893975` (frontier-18/issue-refinement-quarantine-loop/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:3a9b2824…`; evidence `out/experiments/frontier-18/trials/frontier-18-issue-refinement-quarantine-loop-opus-5-5-r3`
- `trial-94540542d1d2` (frontier-18/issue-refinement-quarantine-loop/frontier-b/r3, attempt 1): judged; submission frozen `sha256:ce9857a7…`; evidence `out/experiments/frontier-18/trials/frontier-18-issue-refinement-quarantine-loop-frontier-b-r3`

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

