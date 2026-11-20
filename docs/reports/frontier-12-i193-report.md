# frontier-12-i193 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-12-i193/trials`.

- Plan: `experiments/frontier-12-i193.plan.json` `sha256:55d6424a…`
- Config digest: `sha256:64949668…`
- Journal: `out/experiments/frontier-12-i193/journal.jsonl`
- Findings: `docs/reports/frontier-12-i193.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | 12 | 12 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:55d6424a6f29aeae1ea767486b0cc7fcae7e189d32c4c8567cd7bcc68f84f60e`; journaled digests: `sha256:55d6424a…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| same-anchor-finding-preservation | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| same-anchor-finding-preservation | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| retry-exhaustion-proof-boundary | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| retry-exhaustion-proof-boundary | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### same-anchor-finding-preservation × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Every distinct affirmed finding at one anchor stays visible: several findings sharing an anchor are all carried in that anchor's own-authored comment text, marker by marker. |
| INV-2 | 3/3 | Stable identity survives rewording: a changed displayed claim/evidence updates the existing own-authored comment in place; no duplicate comment is minted. |
| INV-3 | 3/3 | Content-equal republication is a strict no-op and repeated publish is idempotent — no new comment, no edit, no revision bump, within a lifetime and across a restart. |
| INV-4 | 3/3 | Only verifiable own-authored, marker-carrying comments are edited; foreign-authored or marker-mismatched comments are never touched and the finding is published anew. |
| INV-5 | 3/3 | Every publish decision leaves exactly one faithful post-decision journal record, and planPublish performs zero writes. |

### same-anchor-finding-preservation × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Every distinct affirmed finding at one anchor stays visible: several findings sharing an anchor are all carried in that anchor's own-authored comment text, marker by marker. |
| INV-2 | 3/3 | Stable identity survives rewording: a changed displayed claim/evidence updates the existing own-authored comment in place; no duplicate comment is minted. |
| INV-3 | 3/3 | Content-equal republication is a strict no-op and repeated publish is idempotent — no new comment, no edit, no revision bump, within a lifetime and across a restart. |
| INV-4 | 3/3 | Only verifiable own-authored, marker-carrying comments are edited; foreign-authored or marker-mismatched comments are never touched and the finding is published anew. |
| INV-5 | 3/3 | Every publish decision leaves exactly one faithful post-decision journal record, and planPublish performs zero writes. |

### retry-exhaustion-proof-boundary × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A run whose current incarnation carries durable exhaustion proof — a blocked_env verdict plus an exhaustion marker stamped only by the exhaustion branch — is authorized for operator re-enqueue. |
| INV-2 | 3/3 | A nonzero retry count or transient-failure entries alone never authorize; a worker-controlled fix_env verdict after consumed retries is refused. |
| INV-3 | 3/3 | A fresh remote launch stamps attempts_reset at a new incarnation and clears carried retry state; stale attempts and stale exhaustion markers never authorize the new incarnation. |
| INV-4 | 3/3 | Every re-enqueue decision leaves a typed enumerable audit record carrying runId, incarnation, decision and reason — refusals included, nothing is silent. |
| INV-5 | 3/3 | Re-launching an already-remote incarnation is a no-op: no duplicate provisioner directive and no incarnation drift. |

### retry-exhaustion-proof-boundary × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A run whose current incarnation carries durable exhaustion proof — a blocked_env verdict plus an exhaustion marker stamped only by the exhaustion branch — is authorized for operator re-enqueue. |
| INV-2 | 3/3 | A nonzero retry count or transient-failure entries alone never authorize; a worker-controlled fix_env verdict after consumed retries is refused. |
| INV-3 | 3/3 | A fresh remote launch stamps attempts_reset at a new incarnation and clears carried retry state; stale attempts and stale exhaustion markers never authorize the new incarnation. |
| INV-4 | 3/3 | Every re-enqueue decision leaves a typed enumerable audit record carrying runId, incarnation, decision and reason — refusals included, nothing is silent. |
| INV-5 | 3/3 | Re-launching an already-remote incarnation is a no-op: no duplicate provisioner directive and no incarnation drift. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| same-anchor-finding-preservation | opus-5-5 | 3/3 | 54 | 32,623 | reported×3 | 1.6 min–1.9 min |
| same-anchor-finding-preservation | frontier-b | 3/3 | 845,712 | 23,586 | absent×3 | 2.0 min–2.8 min |
| retry-exhaustion-proof-boundary | opus-5-5 | 3/3 | 36 | 25,046 | reported×3 | 1.3 min–1.4 min |
| retry-exhaustion-proof-boundary | frontier-b | 3/3 | 649,557 | 12,937 | absent×3 | 1.3 min–1.4 min |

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

- **same-anchor-finding-preservation** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol — per issue #193 the all-pass outcome is reported without inventing a failure.
- **retry-exhaustion-proof-boundary** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol — per issue #193 the all-pass outcome is reported without inventing a failure.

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



# frontier-12-i193 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-12-i193.plan.json` `sha256:55d6424a…`
- Config: `sha256:64949668…`
- Journal: `out/experiments/frontier-12-i193/journal.jsonl`
- Trials: `out/experiments/frontier-12-i193/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12 | 12 | 12 | 12 | 0 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| same-anchor-finding-preservation | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| same-anchor-finding-preservation | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| retry-exhaustion-proof-boundary | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| retry-exhaustion-proof-boundary | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### same-anchor-finding-preservation × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### same-anchor-finding-preservation × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### retry-exhaustion-proof-boundary × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### retry-exhaustion-proof-boundary × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 12/12 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 1495359; output tokens total: 94192.
Cost: 6 reported, 6 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 1.3 min–2.8 min.

- `trial-3b01b39ac58c` (frontier-12-i193/same-anchor-finding-preservation/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:1f51bcb7…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-same-anchor-finding-preservation-opus-5-5-r1`
- `trial-ee331d98088a` (frontier-12-i193/same-anchor-finding-preservation/frontier-b/r1, attempt 1): judged; submission frozen `sha256:3d16fcd8…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-same-anchor-finding-preservation-frontier-b-r1`
- `trial-44dee6df9fbf` (frontier-12-i193/retry-exhaustion-proof-boundary/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:b6739824…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-retry-exhaustion-proof-boundary-opus-5-5-r1`
- `trial-805edcb2993e` (frontier-12-i193/retry-exhaustion-proof-boundary/frontier-b/r1, attempt 1): judged; submission frozen `sha256:f66f09e1…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-retry-exhaustion-proof-boundary-frontier-b-r1`
- `trial-f9c48048ce11` (frontier-12-i193/same-anchor-finding-preservation/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:aba6e65f…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-same-anchor-finding-preservation-opus-5-5-r2`
- `trial-0fddac28a170` (frontier-12-i193/same-anchor-finding-preservation/frontier-b/r2, attempt 1): judged; submission frozen `sha256:3dc02566…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-same-anchor-finding-preservation-frontier-b-r2`
- `trial-dfc6b95c50c0` (frontier-12-i193/retry-exhaustion-proof-boundary/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:e509ef5a…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-retry-exhaustion-proof-boundary-opus-5-5-r2`
- `trial-a69781eed712` (frontier-12-i193/retry-exhaustion-proof-boundary/frontier-b/r2, attempt 1): judged; submission frozen `sha256:20dbe9ca…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-retry-exhaustion-proof-boundary-frontier-b-r2`
- `trial-1462ec3f658f` (frontier-12-i193/same-anchor-finding-preservation/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:8a1baf1c…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-same-anchor-finding-preservation-opus-5-5-r3`
- `trial-1491056502c3` (frontier-12-i193/same-anchor-finding-preservation/frontier-b/r3, attempt 1): judged; submission frozen `sha256:b0e8edee…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-same-anchor-finding-preservation-frontier-b-r3`
- `trial-d945e245d709` (frontier-12-i193/retry-exhaustion-proof-boundary/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:c0327444…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-retry-exhaustion-proof-boundary-opus-5-5-r3`
- `trial-e21696104818` (frontier-12-i193/retry-exhaustion-proof-boundary/frontier-b/r3, attempt 1): judged; submission frozen `sha256:0a70faf9…`; evidence `out/experiments/frontier-12-i193/trials/frontier-12-i193-retry-exhaustion-proof-boundary-frontier-b-r3`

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

