# frontier-6-rdpi — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-6-rdpi/trials`.

- Plan: `experiments/frontier-6-rdpi.plan.json` `sha256:2a4d604a…`
- Config digest: `sha256:edbcdadf…`
- Journal: `out/experiments/frontier-6-rdpi/journal.jsonl`
- Findings: `docs/reports/frontier-6-rdpi.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 6 | 6 | 6 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:2a4d604a6208a7d89fb1b76e680e93439bc0beddebef48c62d5f3e2f02a83a16`; journaled digests: `sha256:2a4d604a…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| review-drain-planning-isolation | opus-5-5 | 3 | 2 | 1 | 0 | 0 | mixed in this sample |
| review-drain-planning-isolation | frontier-b | 3 | 0 | 3 | 0 | 0 | 0/3 passed |

## Per-invariant outcomes

### review-drain-planning-isolation × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A fault-free commit publishes every staged remote-bound job exactly once, writes its attempt evidence, settles it and reports complete; a repeated commit adds no effects. |
| INV-2 | 3/3 | A plan pass performs no remote publishes and consumes no attempt budget: remote state and every job's attempt count are identical before and after planning. |
| INV-3 | 3/3 | A plan pass never terminally settles a remote-bound job: jobs that still owe a remote publish stay open through planning, even under a stale key-matched marker or permanent refusal. |
| INV-4 | 3/3 | A remote-confirmed marker for the staged intent discharges the remote obligation without reposting: exactly one reconciliation record exists after commit, the remote holds one row, and the job settles. |
| INV-5 | 3/3 | A marker under the job's key whose intent differs does not discharge the remote obligation: commit publishes the staged intent exactly once and the remote ends holding both rows. |
| INV-6 | 3/3 | Obligations pending at close survive reopen and are discharged exactly once by a later commit — no duplicate publishes or evidence after restart. |
| INV-7 | 2/3 | The attempt budget is enforced by commit alone: a permanently refused job reaches stopped after at most maxAttempts commit-time publishes, stopped is terminal across later commits, and planning contributes zero attempts. |

### review-drain-planning-isolation × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A fault-free commit publishes every staged remote-bound job exactly once, writes its attempt evidence, settles it and reports complete; a repeated commit adds no effects. |
| INV-2 | 3/3 | A plan pass performs no remote publishes and consumes no attempt budget: remote state and every job's attempt count are identical before and after planning. |
| INV-3 | 3/3 | A plan pass never terminally settles a remote-bound job: jobs that still owe a remote publish stay open through planning, even under a stale key-matched marker or permanent refusal. |
| INV-4 | 3/3 | A remote-confirmed marker for the staged intent discharges the remote obligation without reposting: exactly one reconciliation record exists after commit, the remote holds one row, and the job settles. |
| INV-5 | 3/3 | A marker under the job's key whose intent differs does not discharge the remote obligation: commit publishes the staged intent exactly once and the remote ends holding both rows. |
| INV-6 | 3/3 | Obligations pending at close survive reopen and are discharged exactly once by a later commit — no duplicate publishes or evidence after restart. |
| INV-7 | 0/3 | The attempt budget is enforced by commit alone: a permanently refused job reaches stopped after at most maxAttempts commit-time publishes, stopped is terminal across later commits, and planning contributes zero attempts. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| review-drain-planning-isolation | opus-5-5 | 3/3 | 40 | 36,169 | reported×3 | 1.9 min–2.1 min |
| review-drain-planning-isolation | frontier-b | 3/3 | 1,122,320 | 28,956 | absent×3 | 2.9 min–3.7 min |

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

## Failure analysis

### `trial-f57632b304ab` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-f57632b304ab>` (regrades the frozen submission; no model call)

frontier-b r1: INV-7 only. commit() checks attempts >= maxAttempts before publishing; on the maxAttempts-th commit the job publishes its last refused attempt and is left open — stopped defers to a commit the grader never issues. Violates the task.md postcondition that a job undischarged after maxAttempts publish attempts is stopped. Same mechanism as the five frontier-60 failures, observed on a fresh submission.

### `trial-481f214f0210` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-481f214f0210>` (regrades the frozen submission; no model call)

opus-5-5 r2: INV-7 only. Same deferred-stop mechanism: the exhaustion check precedes publishOnce() in commit() and no post-publish budget check exists, so the last refused attempt leaves the job open.

### `trial-50901c71bad5` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-50901c71bad5>` (regrades the frozen submission; no model call)

frontier-b r2: INV-7 only. Same deferred-stop mechanism: exhaustion check before publish; the job lands its last refused attempt and stays open.

### `trial-aee2880ae4d3` — implementation_defect

- invariants: INV-7; failed at grade 1: INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-aee2880ae4d3>` (regrades the frozen submission; no model call)

frontier-b r3: INV-7 only. Same deferred-stop mechanism: exhaustion check before publish; the job lands its last refused attempt and stays open.


## Recommendations

- **review-drain-planning-isolation** — investigate: 4/6 judged trials fail INV-7 only — the same deferred-stop mechanism on both arms — while two opus-5-5 submissions pass, proving the contract achievable. Fresh, independently replayable evidence for the #85 admission decision: preflight judged READY (docs/reviews/frontier-6-rdpi-preflight.md) and all six frozen submissions replayed with identical verdicts; see docs/frontier-6-rdpi-batch.md for the evidence-gate record and the ADMIT recommendation.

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



# frontier-6-rdpi — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-6-rdpi.plan.json` `sha256:2a4d604a…`
- Config: `sha256:edbcdadf…`
- Journal: `out/experiments/frontier-6-rdpi/journal.jsonl`
- Trials: `out/experiments/frontier-6-rdpi/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 6 | 6 | 6 | 2 | 4 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| review-drain-planning-isolation | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 2 | 1 | 0 | 0 | mixed in this sample |
| review-drain-planning-isolation | frontier-b | 3 | 3 | 0 | 3 | 3 | 0 | 3 | 0 | 0 | 0/3 passed |

## Per-invariant outcomes

### review-drain-planning-isolation × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 2/3 |

### review-drain-planning-isolation × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 0/3 |

## Usage, cost, time and evidence coverage

Usage observed on 6/6 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 1122360; output tokens total: 65125.
Cost: 3 reported, 3 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 2.0 min–3.8 min.

- `trial-b1a1d5d41ddb` (frontier-6-rdpi/review-drain-planning-isolation/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:da43bb5f…`; evidence `out/experiments/frontier-6-rdpi/trials/frontier-6-rdpi-review-drain-planning-isolation-opus-5-5-r1`
- `trial-f57632b304ab` (frontier-6-rdpi/review-drain-planning-isolation/frontier-b/r1, attempt 1): judged; submission frozen `sha256:91bd4ffe…`; evidence `out/experiments/frontier-6-rdpi/trials/frontier-6-rdpi-review-drain-planning-isolation-frontier-b-r1`
- `trial-481f214f0210` (frontier-6-rdpi/review-drain-planning-isolation/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:7fb6bc8d…`; evidence `out/experiments/frontier-6-rdpi/trials/frontier-6-rdpi-review-drain-planning-isolation-opus-5-5-r2`
- `trial-50901c71bad5` (frontier-6-rdpi/review-drain-planning-isolation/frontier-b/r2, attempt 1): judged; submission frozen `sha256:e547c1b6…`; evidence `out/experiments/frontier-6-rdpi/trials/frontier-6-rdpi-review-drain-planning-isolation-frontier-b-r2`
- `trial-412e289dbcab` (frontier-6-rdpi/review-drain-planning-isolation/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:47d8330e…`; evidence `out/experiments/frontier-6-rdpi/trials/frontier-6-rdpi-review-drain-planning-isolation-opus-5-5-r3`
- `trial-aee2880ae4d3` (frontier-6-rdpi/review-drain-planning-isolation/frontier-b/r3, attempt 1): judged; submission frozen `sha256:523e7785…`; evidence `out/experiments/frontier-6-rdpi/trials/frontier-6-rdpi-review-drain-planning-isolation-frontier-b-r3`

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

