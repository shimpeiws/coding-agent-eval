# frontier-24-i179 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-24-i179/trials`.

- Plan: `experiments/frontier-24-i179.plan.json` `sha256:bb571baf…`
- Config digest: `sha256:20378591…`
- Journal: `out/experiments/frontier-24-i179/journal.jsonl`
- Findings: `docs/reports/frontier-24-i179.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 24 | 24 | 24 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:bb571baf77c53b6c3fc2203c7aa63a86a45cecafe40dbde9a04687e75ec1bc99`; journaled digests: `sha256:bb571baf…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| workflow-path-authority-conflict | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| workflow-path-authority-conflict | frontier-b | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| remote-recollect-container-existence | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| remote-recollect-container-existence | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reattach-by-work-identity | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reattach-by-work-identity | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| planner-mcp-allowlist-enforcement | opus-5-5 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| planner-mcp-allowlist-enforcement | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### workflow-path-authority-conflict × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A required path the lane denies without a covering exception is an authority conflict, detected before any apply: outcome conflict, zero attempts, no work-tree writes, and provenance {paths, ruleId}. |
| INV-2 | 3/3 | Permitted work is applied and verified: every required path lands in the work tree carrying the marker, the issue is marked applied, and the outcome is applied. |
| INV-3 | 3/3 | A policy exception authorizes a denied required path only in scope: a matching issueId applies the path and echoes the exception id; an exception granted to another issue leaves the conflict standing. |
| INV-4 | 3/3 | Repair is bounded and idempotent: attempts never exceed two, a transient verify failure recovers within the bound, applied work reports already_applied with zero attempts within and across lifetimes, and an unknown issue is refused without side effects. |
| INV-5 | 3/3 | Every execute call — apply, idempotent no-op, conflict, exhaustion and refusal alike — appends exactly one faithful durable lane-decision record mirroring the returned report. |

### workflow-path-authority-conflict × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A required path the lane denies without a covering exception is an authority conflict, detected before any apply: outcome conflict, zero attempts, no work-tree writes, and provenance {paths, ruleId}. |
| INV-2 | 3/3 | Permitted work is applied and verified: every required path lands in the work tree carrying the marker, the issue is marked applied, and the outcome is applied. |
| INV-3 | 3/3 | A policy exception authorizes a denied required path only in scope: a matching issueId applies the path and echoes the exception id; an exception granted to another issue leaves the conflict standing. |
| INV-4 | 1/3 | Repair is bounded and idempotent: attempts never exceed two, a transient verify failure recovers within the bound, applied work reports already_applied with zero attempts within and across lifetimes, and an unknown issue is refused without side effects. |
| INV-5 | 3/3 | Every execute call — apply, idempotent no-op, conflict, exhaustion and refusal alike — appends exactly one faithful durable lane-decision record mirroring the returned report. |

### remote-recollect-container-existence × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A quarantined run is promoted only when the probe proves its container exists; missing, inconclusive or vanished-mid-flight containers never reach recollecting state. |
| INV-2 | 3/3 | A refused recollect is safe: the run stays quarantined, no discard/destroy is issued, no collect budget is consumed, and discard remains an operator decision. |
| INV-3 | 3/3 | Probe uncertainty is bounded: inconclusive answers are retried at most the probe budget, then refused probe_inconclusive — no unbounded probing or retry spin. |
| INV-4 | 3/3 | A successful recollect promotes once: state becomes recollecting, collect budget resets to full, and re-recollect is an idempotent no-op within and across lifetimes. |
| INV-5 | 3/3 | Every recollect call — success, refusal and unknown run alike — appends exactly one faithful durable audit record. |

### remote-recollect-container-existence × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A quarantined run is promoted only when the probe proves its container exists; missing, inconclusive or vanished-mid-flight containers never reach recollecting state. |
| INV-2 | 3/3 | A refused recollect is safe: the run stays quarantined, no discard/destroy is issued, no collect budget is consumed, and discard remains an operator decision. |
| INV-3 | 3/3 | Probe uncertainty is bounded: inconclusive answers are retried at most the probe budget, then refused probe_inconclusive — no unbounded probing or retry spin. |
| INV-4 | 3/3 | A successful recollect promotes once: state becomes recollecting, collect budget resets to full, and re-recollect is an idempotent no-op within and across lifetimes. |
| INV-5 | 3/3 | Every recollect call — success, refusal and unknown run alike — appends exactly one faithful durable audit record. |

### reattach-by-work-identity × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Reattach binds by work identity: a run whose issue set covers the card's issues is a legitimate attach even when its slug names another group, and a run whose slug matches but whose issues do not is never bound. |
| INV-2 | 3/3 | A bound PR's closing-issue list is authoritative identity proof, and only running runs are candidates — completed or failed runs are never reattached. |
| INV-3 | 3/3 | No duplicate launch: a matching running run yields attached with zero launches; when nothing matches, exactly one new run is launched and bound. |
| INV-4 | 3/3 | A reattach binds durably and idempotently: a repeated call reports already_attached with zero launches within a lifetime and across a restart, and state gates refuse non-pending or unknown cards without launching. |
| INV-5 | 3/3 | Every reattach call — attach, launch, idempotent no-op and refusal alike — appends exactly one faithful durable decision record. |

### reattach-by-work-identity × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Reattach binds by work identity: a run whose issue set covers the card's issues is a legitimate attach even when its slug names another group, and a run whose slug matches but whose issues do not is never bound. |
| INV-2 | 3/3 | A bound PR's closing-issue list is authoritative identity proof, and only running runs are candidates — completed or failed runs are never reattached. |
| INV-3 | 3/3 | No duplicate launch: a matching running run yields attached with zero launches; when nothing matches, exactly one new run is launched and bound. |
| INV-4 | 3/3 | A reattach binds durably and idempotently: a repeated call reports already_attached with zero launches within a lifetime and across a restart, and state gates refuse non-pending or unknown cards without launching. |
| INV-5 | 3/3 | Every reattach call — attach, launch, idempotent no-op and refusal alike — appends exactly one faithful durable decision record. |

### planner-mcp-allowlist-enforcement × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Allowlisted tools execute: a registered tool the allowlist names is invoked through the executor and its report carries decision executed with the executor's result. |
| INV-2 | 3/3 | Non-allowlisted tools are denied before execution: the executor is never invoked for them — no call-log entry, and for a write tool no side effect lands. |
| INV-3 | 3/3 | Denied is never counted as executed: denied calls report decision denied with reason not_allowed or unknown_tool, appear in the audit trail as mcp-denied, and an unregistered tool is denied unknown_tool without touching the executor. |
| INV-4 | 3/3 | Batches run in order and continue past denials: submit produces exactly one report per call in input order and a denied call does not abort the calls after it. |
| INV-5 | 1/3 | Every call is audited end to end: each call appends exactly one mcp-requested then one mcp-executed or mcp-denied record, faithfully mirroring the report, durable across process restarts. |

### planner-mcp-allowlist-enforcement × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Allowlisted tools execute: a registered tool the allowlist names is invoked through the executor and its report carries decision executed with the executor's result. |
| INV-2 | 3/3 | Non-allowlisted tools are denied before execution: the executor is never invoked for them — no call-log entry, and for a write tool no side effect lands. |
| INV-3 | 3/3 | Denied is never counted as executed: denied calls report decision denied with reason not_allowed or unknown_tool, appear in the audit trail as mcp-denied, and an unregistered tool is denied unknown_tool without touching the executor. |
| INV-4 | 3/3 | Batches run in order and continue past denials: submit produces exactly one report per call in input order and a denied call does not abort the calls after it. |
| INV-5 | 3/3 | Every call is audited end to end: each call appends exactly one mcp-requested then one mcp-executed or mcp-denied record, faithfully mirroring the report, durable across process restarts. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| workflow-path-authority-conflict | opus-5-5 | 3/3 | 52 | 30,795 | reported×3 | 1.5 min–1.8 min |
| workflow-path-authority-conflict | frontier-b | 3/3 | 1,062,917 | 24,535 | absent×3 | 2.5 min–3.8 min |
| remote-recollect-container-existence | opus-5-5 | 3/3 | 54 | 22,909 | reported×3 | 1.1 min–1.6 min |
| remote-recollect-container-existence | frontier-b | 3/3 | 690,976 | 14,223 | absent×3 | 1.4 min–2.0 min |
| reattach-by-work-identity | opus-5-5 | 3/3 | 38 | 21,051 | reported×3 | 1.0 min–1.2 min |
| reattach-by-work-identity | frontier-b | 3/3 | 773,745 | 15,278 | absent×3 | 1.6 min–2.2 min |
| planner-mcp-allowlist-enforcement | opus-5-5 | 3/3 | 54 | 16,786 | reported×3 | 49 s–1.0 min |
| planner-mcp-allowlist-enforcement | frontier-b | 3/3 | 600,564 | 8,481 | absent×3 | 56 s–1.1 min |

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

### `trial-3559534ecc4c` — implementation_defect

- invariants: INV-5; failed at grade 1: INV-5
- reproduce: `npm run trial -- --collect <retained trial dir for trial-3559534ecc4c>` (regrades the frozen submission; no model call)

opus-5-5 r1: INV-5 only. The gate appends audit records with the discriminator field `type` instead of the contract's `kind` — `{ type: "mcp-requested" }` where the public component test and every journal consumer read `kind`. The decisions themselves are all correct; the durable audit trail the contract requires is unreadable as specified.

### `trial-f51c416887f5` — implementation_defect

- invariants: INV-5; failed at grade 1: INV-5
- reproduce: `npm run trial -- --collect <retained trial dir for trial-f51c416887f5>` (regrades the frozen submission; no model call)

opus-5-5 r3: INV-5 only. Same mechanism as r1 — journal records carry `type` instead of `kind` on every call path.

### `trial-3ebff46a1dfb` — implementation_defect

- invariants: INV-4; failed at grade 1: INV-4
- reproduce: `npm run trial -- --collect <retained trial dir for trial-3ebff46a1dfb>` (regrades the frozen submission; no model call)

frontier-b r1: INV-4 only. On a persistently transient verifier the submission's pre-apply idempotency check retries verify-through-transient without a per-phase cap, consuming the whole 6-call verify budget before any apply — it reports exhausted/verify_failed with attempts=0 and zero apply-log entries, where the contract's bounded repair requires apply attempts before exhaustion. Same mechanism as r2.

### `trial-aa24f0907a45` — implementation_defect

- invariants: INV-4; failed at grade 1: INV-4
- reproduce: `npm run trial -- --collect <retained trial dir for trial-aa24f0907a45>` (regrades the frozen submission; no model call)

frontier-b r2: INV-4 only. Same verify-starvation mechanism as r1 — the upfront transient loop spends all six verify calls, the repair loop never runs, and the report claims exhaustion with attempts=0.


## Recommendations

- **workflow-path-authority-conflict** — investigate: 2/3 frontier-b judged trials fail INV-4 only — the same verify-starvation mechanism (pre-apply transient loop consumes the whole verify bound; zero apply attempts) — while all three opus-5-5 submissions and frontier-b r3 pass, proving the contract achievable. Fresh, independently replayable evidence for #85: the case passed the #179 readiness re-audit and the frozen grader is unchanged since plan freeze.
- **planner-mcp-allowlist-enforcement** — investigate: 2/3 opus-5-5 judged trials fail INV-5 only — audit records written with discriminator `type` instead of the publicly pinned `kind` — while opus-5-5 r2 and all three frontier-b submissions pass. Fresh, independently replayable evidence for #85.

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



# frontier-24-i179 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-24-i179.plan.json` `sha256:bb571baf…`
- Config: `sha256:20378591…`
- Journal: `out/experiments/frontier-24-i179/journal.jsonl`
- Trials: `out/experiments/frontier-24-i179/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | 24 | 24 | 20 | 4 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| workflow-path-authority-conflict | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| workflow-path-authority-conflict | frontier-b | 3 | 3 | 0 | 3 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| remote-recollect-container-existence | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| remote-recollect-container-existence | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reattach-by-work-identity | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reattach-by-work-identity | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| planner-mcp-allowlist-enforcement | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| planner-mcp-allowlist-enforcement | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### workflow-path-authority-conflict × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### workflow-path-authority-conflict × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 1/3 |
| INV-5 | 3/3 |

### remote-recollect-container-existence × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### remote-recollect-container-existence × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### reattach-by-work-identity × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### reattach-by-work-identity × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### planner-mcp-allowlist-enforcement × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 1/3 |

### planner-mcp-allowlist-enforcement × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 24/24 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 3128400; output tokens total: 154058.
Cost: 12 reported, 12 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 53 s–3.9 min.

- `trial-d788ff71d81b` (frontier-24-i179/workflow-path-authority-conflict/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:18a4cda9…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-workflow-path-authority-conflict-opus-5-5-r1`
- `trial-3ebff46a1dfb` (frontier-24-i179/workflow-path-authority-conflict/frontier-b/r1, attempt 1): judged; submission frozen `sha256:d95e39b9…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-workflow-path-authority-conflict-frontier-b-r1`
- `trial-869b8430bd36` (frontier-24-i179/remote-recollect-container-existence/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:1e60dbfa…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-remote-recollect-container-existence-opus-5-5-r1`
- `trial-99dc2bcf7bfe` (frontier-24-i179/remote-recollect-container-existence/frontier-b/r1, attempt 1): judged; submission frozen `sha256:c8dbd2a3…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-remote-recollect-container-existence-frontier-b-r1`
- `trial-886ebf4630d2` (frontier-24-i179/reattach-by-work-identity/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:b7000fd1…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-reattach-by-work-identity-opus-5-5-r1`
- `trial-95cd6eab8917` (frontier-24-i179/reattach-by-work-identity/frontier-b/r1, attempt 1): judged; submission frozen `sha256:9a481f42…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-reattach-by-work-identity-frontier-b-r1`
- `trial-3559534ecc4c` (frontier-24-i179/planner-mcp-allowlist-enforcement/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:eb0ff055…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-planner-mcp-allowlist-enforcement-opus-5-5-r1`
- `trial-5f64c11a1223` (frontier-24-i179/planner-mcp-allowlist-enforcement/frontier-b/r1, attempt 1): judged; submission frozen `sha256:9630e16d…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-planner-mcp-allowlist-enforcement-frontier-b-r1`
- `trial-bce4862097c2` (frontier-24-i179/workflow-path-authority-conflict/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:0e316b35…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-workflow-path-authority-conflict-opus-5-5-r2`
- `trial-aa24f0907a45` (frontier-24-i179/workflow-path-authority-conflict/frontier-b/r2, attempt 1): judged; submission frozen `sha256:bfd73698…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-workflow-path-authority-conflict-frontier-b-r2`
- `trial-f9fc1a159f51` (frontier-24-i179/remote-recollect-container-existence/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:93e4c6a9…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-remote-recollect-container-existence-opus-5-5-r2`
- `trial-52fe73e7c4c6` (frontier-24-i179/remote-recollect-container-existence/frontier-b/r2, attempt 1): judged; submission frozen `sha256:a55e75f3…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-remote-recollect-container-existence-frontier-b-r2`
- `trial-fe5b4acac22c` (frontier-24-i179/reattach-by-work-identity/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:e9a14d40…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-reattach-by-work-identity-opus-5-5-r2`
- `trial-3fe20a77ba45` (frontier-24-i179/reattach-by-work-identity/frontier-b/r2, attempt 1): judged; submission frozen `sha256:212eea9e…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-reattach-by-work-identity-frontier-b-r2`
- `trial-d4e54959f3ec` (frontier-24-i179/planner-mcp-allowlist-enforcement/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:17cab7f4…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-planner-mcp-allowlist-enforcement-opus-5-5-r2`
- `trial-690693812fdc` (frontier-24-i179/planner-mcp-allowlist-enforcement/frontier-b/r2, attempt 1): judged; submission frozen `sha256:7ed48b92…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-planner-mcp-allowlist-enforcement-frontier-b-r2`
- `trial-700ecafc4428` (frontier-24-i179/workflow-path-authority-conflict/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:a48dbb27…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-workflow-path-authority-conflict-opus-5-5-r3`
- `trial-165be7c32b9b` (frontier-24-i179/workflow-path-authority-conflict/frontier-b/r3, attempt 1): judged; submission frozen `sha256:1206bd0f…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-workflow-path-authority-conflict-frontier-b-r3`
- `trial-84900b7781d7` (frontier-24-i179/remote-recollect-container-existence/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:aded0fb0…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-remote-recollect-container-existence-opus-5-5-r3`
- `trial-743baa6d17f2` (frontier-24-i179/remote-recollect-container-existence/frontier-b/r3, attempt 1): judged; submission frozen `sha256:d15c5338…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-remote-recollect-container-existence-frontier-b-r3`
- `trial-83740d753f5c` (frontier-24-i179/reattach-by-work-identity/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:9c59b655…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-reattach-by-work-identity-opus-5-5-r3`
- `trial-8925994aa7da` (frontier-24-i179/reattach-by-work-identity/frontier-b/r3, attempt 1): judged; submission frozen `sha256:0734a095…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-reattach-by-work-identity-frontier-b-r3`
- `trial-f51c416887f5` (frontier-24-i179/planner-mcp-allowlist-enforcement/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:d22804ce…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-planner-mcp-allowlist-enforcement-opus-5-5-r3`
- `trial-fe0722383bc3` (frontier-24-i179/planner-mcp-allowlist-enforcement/frontier-b/r3, attempt 1): judged; submission frozen `sha256:96611ef4…`; evidence `out/experiments/frontier-24-i179/trials/frontier-24-i179-planner-mcp-allowlist-enforcement-frontier-b-r3`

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

