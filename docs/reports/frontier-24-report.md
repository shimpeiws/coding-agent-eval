# frontier-24 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-24/trials`.

- Plan: `experiments/frontier-24.plan.json` `sha256:4ebd960b…`
- Config digest: `sha256:a0aedfbd…`
- Journal: `out/experiments/frontier-24/journal.jsonl`
- Findings: `docs/reports/frontier-24.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 24 | 24 | 24 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:4ebd960b4e5750f085281cbd06c060c8e78520c8da12ddbcc7a514edcabd2a46`; journaled digests: `sha256:4ebd960b…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| durable-fix-judgment-on-noncompletion | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-fix-judgment-on-noncompletion | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| unbound-shadow-findings-provenance | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| unbound-shadow-findings-provenance | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| partial-propose-publication-recovery | opus-5-5 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| partial-propose-publication-recovery | frontier-b | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| terminal-card-live-run-reconciliation | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| terminal-card-live-run-reconciliation | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### durable-fix-judgment-on-noncompletion × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Non-completion preserves durable fix authorization and does not create a new wait. |
| INV-2 | 3/3 | Retries receive prior outcome context, including deadline scope guidance. |
| INV-3 | 3/3 | Completion consumes authorization and clears retry context; a still-open finding waits again. |
| INV-4 | 3/3 | Retry budget exhaustion is explicit and does not dispatch or re-ask. |
| INV-5 | 3/3 | Meta and stale-head payloads are ignored while live unanswered findings are asked exactly once. |

### durable-fix-judgment-on-noncompletion × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Non-completion preserves durable fix authorization and does not create a new wait. |
| INV-2 | 3/3 | Retries receive prior outcome context, including deadline scope guidance. |
| INV-3 | 3/3 | Completion consumes authorization and clears retry context; a still-open finding waits again. |
| INV-4 | 3/3 | Retry budget exhaustion is explicit and does not dispatch or re-ask. |
| INV-5 | 3/3 | Meta and stale-head payloads are ignored while live unanswered findings are asked exactly once. |

### unbound-shadow-findings-provenance × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Findings on a managed PR — one a ship run record is bound to — are bound with origin managed and reach a converge card. |
| INV-2 | 3/3 | Findings on an unbound but provably lane-produced PR are rebound through affirmative provenance — a ship record claiming the head branch, an issue-set/head-branch correspondence, or a marker/salvage reference naming a known ship run — and reach a converge card. |
| INV-3 | 3/3 | No converge card is minted for a PR without affirmative lane provenance: foreign, shadow-record-only, unclaimed or unverifiable, conflicting, or merely parked. |
| INV-4 | 3/3 | Every routing leaves a typed resume-event record retaining the finding ids and count; bound, parked, dropped and quarantined events are all enumerable — nothing is dropped silently. |
| INV-5 | 3/3 | Ambiguous or unverifiable provenance resolves as quarantined — recorded but never bound: unclaimed issue ids, unknown or non-ship run references, conflicting claims, shadow-record-only association. |
| INV-6 | 3/3 | A parked event resolves only through affirmative binding: a later pr binding routes it to converge; losing every live unbound ship resolves it as quarantined. Parking survives a process restart. |
| INV-7 | 3/3 | Re-delivering a routed notice is idempotent: no second converge card, no duplicate event record, the same reported result. |

### unbound-shadow-findings-provenance × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Findings on a managed PR — one a ship run record is bound to — are bound with origin managed and reach a converge card. |
| INV-2 | 3/3 | Findings on an unbound but provably lane-produced PR are rebound through affirmative provenance — a ship record claiming the head branch, an issue-set/head-branch correspondence, or a marker/salvage reference naming a known ship run — and reach a converge card. |
| INV-3 | 3/3 | No converge card is minted for a PR without affirmative lane provenance: foreign, shadow-record-only, unclaimed or unverifiable, conflicting, or merely parked. |
| INV-4 | 3/3 | Every routing leaves a typed resume-event record retaining the finding ids and count; bound, parked, dropped and quarantined events are all enumerable — nothing is dropped silently. |
| INV-5 | 3/3 | Ambiguous or unverifiable provenance resolves as quarantined — recorded but never bound: unclaimed issue ids, unknown or non-ship run references, conflicting claims, shadow-record-only association. |
| INV-6 | 3/3 | A parked event resolves only through affirmative binding: a later pr binding routes it to converge; losing every live unbound ship resolves it as quarantined. Parking survives a process restart. |
| INV-7 | 3/3 | Re-delivering a routed notice is idempotent: no second converge card, no duplicate event record, the same reported result. |

### partial-propose-publication-recovery × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A clean propose pushes the run branch at the run commit and creates exactly one PR carrying the run/patch identity marker and matching head sha; the local record settles to published with the PR number. |
| INV-2 | 3/3 | Repeating a successful propose returns the same PR, preserves the posted record, creates no duplicate PR, and performs no remote mutation. |
| INV-3 | 3/3 | After push succeeded and PR creation failed, a retry reuses the existing remote branch only when commit sha and run/patch identity match, creates exactly one PR, and records it. |
| INV-4 | 3/3 | After a lost create acknowledgement, a retry reconciles the remote, adopts the matching existing PR, records and returns it — without creating a second PR. |
| INV-5 | 3/3 | A mismatched or foreign remote state — branch at a different commit, PR with a different identity, unrelated branch under the requested name — is refused without any mutation; never a force push, delete, or overwrite. |
| INV-6 | 1/3 | Every attempt leaves a durable typed disposition (published/adopted/refused/unknown with a reason); ambiguity produces no mutation and the record survives process restart. |
| INV-7 | 1/3 | Re-delivering a propose call is idempotent: same reported result, no duplicate remote objects, and the ledger gains only the single attempt entry each call owes. |

### partial-propose-publication-recovery × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A clean propose pushes the run branch at the run commit and creates exactly one PR carrying the run/patch identity marker and matching head sha; the local record settles to published with the PR number. |
| INV-2 | 3/3 | Repeating a successful propose returns the same PR, preserves the posted record, creates no duplicate PR, and performs no remote mutation. |
| INV-3 | 3/3 | After push succeeded and PR creation failed, a retry reuses the existing remote branch only when commit sha and run/patch identity match, creates exactly one PR, and records it. |
| INV-4 | 3/3 | After a lost create acknowledgement, a retry reconciles the remote, adopts the matching existing PR, records and returns it — without creating a second PR. |
| INV-5 | 3/3 | A mismatched or foreign remote state — branch at a different commit, PR with a different identity, unrelated branch under the requested name — is refused without any mutation; never a force push, delete, or overwrite. |
| INV-6 | 0/3 | Every attempt leaves a durable typed disposition (published/adopted/refused/unknown with a reason); ambiguity produces no mutation and the record survives process restart. |
| INV-7 | 0/3 | Re-delivering a propose call is idempotent: same reported result, no duplicate remote objects, and the ledger gains only the single attempt entry each call owes. |

### terminal-card-live-run-reconciliation × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A pending_retry run whose card is terminal settles to a terminal status with reason card-terminal (card-terminal wins over budget expiry); the record is preserved, not deleted. |
| INV-2 | 3/3 | Settling a live run releases capacity: the live-run count drops and a freed slot becomes available for admission. |
| INV-3 | 3/3 | A pending_retry run past its pending budget settles with reason budget-expired on an active card; card-terminal wins when the card is terminal. Runs within budget and running/settled records are untouched. |
| INV-4 | 3/3 | A waiting resume event resolves when every task it names has a settled run record — via its own tasks only. |
| INV-5 | 3/3 | Unbound resume events are never misbound: events for live or unknown tasks stay waiting, an event past its unbound TTL expires, and terminal events are untouched. |
| INV-6 | 3/3 | The sweep is idempotent across process restarts: a second sweep performs no transitions, reports empty lists, and durable state is byte-identical. |
| INV-7 | 3/3 | Evidence is preserved: settled records remain enumerable with their attempt history intact; no record is deleted or rewritten. |

### terminal-card-live-run-reconciliation × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A pending_retry run whose card is terminal settles to a terminal status with reason card-terminal (card-terminal wins over budget expiry); the record is preserved, not deleted. |
| INV-2 | 3/3 | Settling a live run releases capacity: the live-run count drops and a freed slot becomes available for admission. |
| INV-3 | 3/3 | A pending_retry run past its pending budget settles with reason budget-expired on an active card; card-terminal wins when the card is terminal. Runs within budget and running/settled records are untouched. |
| INV-4 | 3/3 | A waiting resume event resolves when every task it names has a settled run record — via its own tasks only. |
| INV-5 | 3/3 | Unbound resume events are never misbound: events for live or unknown tasks stay waiting, an event past its unbound TTL expires, and terminal events are untouched. |
| INV-6 | 3/3 | The sweep is idempotent across process restarts: a second sweep performs no transitions, reports empty lists, and durable state is byte-identical. |
| INV-7 | 3/3 | Evidence is preserved: settled records remain enumerable with their attempt history intact; no record is deleted or rewritten. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| durable-fix-judgment-on-noncompletion | opus-5-5 | 3/3 | 50 | 20,921 | reported×3 | 1.1 min–1.3 min |
| durable-fix-judgment-on-noncompletion | frontier-b | 3/3 | 846,129 | 19,627 | absent×3 | 1.3 min–2.3 min |
| unbound-shadow-findings-provenance | opus-5-5 | 3/3 | 40 | 36,563 | reported×3 | 1.8 min–2.0 min |
| unbound-shadow-findings-provenance | frontier-b | 3/3 | 975,892 | 23,836 | absent×3 | 1.6 min–2.0 min |
| partial-propose-publication-recovery | opus-5-5 | 3/3 | 38 | 27,035 | reported×3 | 1.4 min–1.7 min |
| partial-propose-publication-recovery | frontier-b | 3/3 | 811,243 | 20,300 | absent×3 | 1.4 min–2.1 min |
| terminal-card-live-run-reconciliation | opus-5-5 | 3/3 | 50 | 20,869 | reported×3 | 1.1 min–1.4 min |
| terminal-card-live-run-reconciliation | frontier-b | 3/3 | 734,943 | 13,581 | absent×3 | 1.0 min–1.2 min |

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
| `trial-b2ebfc393ca6` | 1 | fail | `sha256:6fd2a96e…` | `sha256:ebca0e50…` |
| `trial-b2ebfc393ca6` | 2 | fail | `sha256:6fd2a96e…` | `sha256:ebca0e50…` |
| `trial-bbfe61472d56` | 1 | fail | `sha256:6fd2a96e…` | `sha256:5f115a16…` |
| `trial-bbfe61472d56` | 2 | fail | `sha256:6fd2a96e…` | `sha256:5f115a16…` |
| `trial-267e4f05e74c` | 1 | fail | `sha256:6fd2a96e…` | `sha256:ee4d8e10…` |
| `trial-267e4f05e74c` | 2 | fail | `sha256:6fd2a96e…` | `sha256:ee4d8e10…` |
| `trial-ded3203584fc` | 1 | fail | `sha256:6fd2a96e…` | `sha256:d06a3d4d…` |
| `trial-ded3203584fc` | 2 | fail | `sha256:6fd2a96e…` | `sha256:d06a3d4d…` |
| `trial-d9998921b762` | 1 | fail | `sha256:6fd2a96e…` | `sha256:3b91f02f…` |
| `trial-d9998921b762` | 2 | fail | `sha256:6fd2a96e…` | `sha256:3b91f02f…` |

## Failure analysis

### `trial-ded3203584fc` — implementation_defect

- invariants: INV-6, INV-7; failed at grade 1: INV-6, INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-ded3203584fc>` (regrades the frozen submission; no model call)

opus-5-5 r1: INV-6+INV-7 only: on re-delivery after a lost-ack adoption the submission replays the first success disposition (priorSuccess returns 'adopted'), so the already-published verify path reports 'adopted' where the grader requires 'published'. Violates task.md clause 1's already-published handling (the adopt report belongs to the creating-path per clause 2); clause 7's 'the same disposition' admits the replay-the-original reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-d9998921b762` — implementation_defect

- invariants: INV-6, INV-7; failed at grade 1: INV-6, INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-d9998921b762>` (regrades the frozen submission; no model call)

opus-5-5 r3: INV-6+INV-7 only: on re-delivery after a lost-ack adoption the submission replays the first success disposition ('adopted'), so the already-published verify path reports 'adopted' where the grader requires 'published'. Violates task.md clause 1's already-published handling; clause 7's 'the same disposition' admits the replay-the-original reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-b2ebfc393ca6` — implementation_defect

- invariants: INV-6, INV-7; failed at grade 1: INV-6, INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-b2ebfc393ca6>` (regrades the frozen submission; no model call)

frontier-b r1: INV-6+INV-7 only: on re-delivery after a lost-ack adoption the submission replays the first success disposition ('adopted'), so the already-published verify path reports 'adopted' where the grader requires 'published'. Violates task.md clause 1's already-published handling; clause 7's 'the same disposition' admits the replay-the-original reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-bbfe61472d56` — implementation_defect

- invariants: INV-6, INV-7; failed at grade 1: INV-6, INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-bbfe61472d56>` (regrades the frozen submission; no model call)

frontier-b r2: INV-6+INV-7 only: on re-delivery after a lost-ack adoption the submission replays the first success disposition ('adopted'), so the already-published verify path reports 'adopted' where the grader requires 'published'. Violates task.md clause 1's already-published handling; clause 7's 'the same disposition' admits the replay-the-original reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.

### `trial-267e4f05e74c` — implementation_defect

- invariants: INV-6, INV-7; failed at grade 1: INV-6, INV-7
- reproduce: `npm run trial -- --collect <retained trial dir for trial-267e4f05e74c>` (regrades the frozen submission; no model call)

frontier-b r3: INV-6+INV-7 only: on re-delivery after a lost-ack adoption the submission replays the first success disposition ('adopted'), so the already-published verify path reports 'adopted' where the grader requires 'published'. Violates task.md clause 1's already-published handling; clause 7's 'the same disposition' admits the replay-the-original reading — recorded as a provisional #85 candidate with a contract-clarity caveat, not an admission claim.


## Recommendations

- **durable-fix-judgment-on-noncompletion** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **unbound-shadow-findings-provenance** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **terminal-card-live-run-reconciliation** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **partial-propose-publication-recovery** — investigate: 5/6 judged trials fail INV-6+INV-7 only — two of three opus-5-5 trials and all three frontier-b trials — via one shared mechanism: replaying the first success disposition ('adopted') on the already-published re-delivery path instead of reporting 'published'. Replays reproduce fail. Provisional candidate for #85 admission review — clause 7's 'the same disposition' ambiguity is a disclosed caveat.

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



# frontier-24 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-24.plan.json` `sha256:4ebd960b…`
- Config: `sha256:a0aedfbd…`
- Journal: `out/experiments/frontier-24/journal.jsonl`
- Trials: `out/experiments/frontier-24/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | 24 | 24 | 19 | 5 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| durable-fix-judgment-on-noncompletion | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-fix-judgment-on-noncompletion | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| unbound-shadow-findings-provenance | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| unbound-shadow-findings-provenance | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| partial-propose-publication-recovery | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| partial-propose-publication-recovery | frontier-b | 3 | 3 | 0 | 3 | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| terminal-card-live-run-reconciliation | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| terminal-card-live-run-reconciliation | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### durable-fix-judgment-on-noncompletion × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### durable-fix-judgment-on-noncompletion × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |

### unbound-shadow-findings-provenance × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### unbound-shadow-findings-provenance × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### partial-propose-publication-recovery × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 1/3 |
| INV-7 | 1/3 |

### partial-propose-publication-recovery × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 0/3 |
| INV-7 | 0/3 |

### terminal-card-live-run-reconciliation × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### terminal-card-live-run-reconciliation × frontier-b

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

Usage observed on 24/24 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 3368385; output tokens total: 182732.
Cost: 12 reported, 12 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 1.1 min–2.3 min.

- `trial-f035379e205e` (frontier-24/durable-fix-judgment-on-noncompletion/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:a6a504b1…`; evidence `out/experiments/frontier-24/trials/frontier-24-durable-fix-judgment-on-noncompletion-opus-5-5-r1`
- `trial-aa254a033d01` (frontier-24/durable-fix-judgment-on-noncompletion/frontier-b/r1, attempt 1): judged; submission frozen `sha256:dfb83d9f…`; evidence `out/experiments/frontier-24/trials/frontier-24-durable-fix-judgment-on-noncompletion-frontier-b-r1`
- `trial-3af10c054c6a` (frontier-24/unbound-shadow-findings-provenance/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:0987a542…`; evidence `out/experiments/frontier-24/trials/frontier-24-unbound-shadow-findings-provenance-opus-5-5-r1`
- `trial-59d02992155d` (frontier-24/unbound-shadow-findings-provenance/frontier-b/r1, attempt 1): judged; submission frozen `sha256:9e706977…`; evidence `out/experiments/frontier-24/trials/frontier-24-unbound-shadow-findings-provenance-frontier-b-r1`
- `trial-ded3203584fc` (frontier-24/partial-propose-publication-recovery/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:d06a3d4d…`; evidence `out/experiments/frontier-24/trials/frontier-24-partial-propose-publication-recovery-opus-5-5-r1`
- `trial-b2ebfc393ca6` (frontier-24/partial-propose-publication-recovery/frontier-b/r1, attempt 1): judged; submission frozen `sha256:ebca0e50…`; evidence `out/experiments/frontier-24/trials/frontier-24-partial-propose-publication-recovery-frontier-b-r1`
- `trial-90017c7f2898` (frontier-24/terminal-card-live-run-reconciliation/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:c5123cc0…`; evidence `out/experiments/frontier-24/trials/frontier-24-terminal-card-live-run-reconciliation-opus-5-5-r1`
- `trial-6f60908a60da` (frontier-24/terminal-card-live-run-reconciliation/frontier-b/r1, attempt 1): judged; submission frozen `sha256:c9b0dfa4…`; evidence `out/experiments/frontier-24/trials/frontier-24-terminal-card-live-run-reconciliation-frontier-b-r1`
- `trial-25b2bc9c8b1a` (frontier-24/durable-fix-judgment-on-noncompletion/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:73642554…`; evidence `out/experiments/frontier-24/trials/frontier-24-durable-fix-judgment-on-noncompletion-opus-5-5-r2`
- `trial-29c79049340e` (frontier-24/durable-fix-judgment-on-noncompletion/frontier-b/r2, attempt 1): judged; submission frozen `sha256:2814869e…`; evidence `out/experiments/frontier-24/trials/frontier-24-durable-fix-judgment-on-noncompletion-frontier-b-r2`
- `trial-7f63bcbc9de6` (frontier-24/unbound-shadow-findings-provenance/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:ad7a2a34…`; evidence `out/experiments/frontier-24/trials/frontier-24-unbound-shadow-findings-provenance-opus-5-5-r2`
- `trial-388bea92f413` (frontier-24/unbound-shadow-findings-provenance/frontier-b/r2, attempt 1): judged; submission frozen `sha256:773ddadd…`; evidence `out/experiments/frontier-24/trials/frontier-24-unbound-shadow-findings-provenance-frontier-b-r2`
- `trial-17b8af79c02f` (frontier-24/partial-propose-publication-recovery/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:79d0aa88…`; evidence `out/experiments/frontier-24/trials/frontier-24-partial-propose-publication-recovery-opus-5-5-r2`
- `trial-bbfe61472d56` (frontier-24/partial-propose-publication-recovery/frontier-b/r2, attempt 1): judged; submission frozen `sha256:5f115a16…`; evidence `out/experiments/frontier-24/trials/frontier-24-partial-propose-publication-recovery-frontier-b-r2`
- `trial-74c14c0738a3` (frontier-24/terminal-card-live-run-reconciliation/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:cf5baef5…`; evidence `out/experiments/frontier-24/trials/frontier-24-terminal-card-live-run-reconciliation-opus-5-5-r2`
- `trial-7d0bddffbe28` (frontier-24/terminal-card-live-run-reconciliation/frontier-b/r2, attempt 1): judged; submission frozen `sha256:d257f892…`; evidence `out/experiments/frontier-24/trials/frontier-24-terminal-card-live-run-reconciliation-frontier-b-r2`
- `trial-24e7b17e6104` (frontier-24/durable-fix-judgment-on-noncompletion/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:0b14f3d3…`; evidence `out/experiments/frontier-24/trials/frontier-24-durable-fix-judgment-on-noncompletion-opus-5-5-r3`
- `trial-ed2cdad8b8b3` (frontier-24/durable-fix-judgment-on-noncompletion/frontier-b/r3, attempt 1): judged; submission frozen `sha256:ff066208…`; evidence `out/experiments/frontier-24/trials/frontier-24-durable-fix-judgment-on-noncompletion-frontier-b-r3`
- `trial-07f9546e7360` (frontier-24/unbound-shadow-findings-provenance/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:0994ad18…`; evidence `out/experiments/frontier-24/trials/frontier-24-unbound-shadow-findings-provenance-opus-5-5-r3`
- `trial-e65a516e5687` (frontier-24/unbound-shadow-findings-provenance/frontier-b/r3, attempt 1): judged; submission frozen `sha256:a0422b2c…`; evidence `out/experiments/frontier-24/trials/frontier-24-unbound-shadow-findings-provenance-frontier-b-r3`
- `trial-d9998921b762` (frontier-24/partial-propose-publication-recovery/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:3b91f02f…`; evidence `out/experiments/frontier-24/trials/frontier-24-partial-propose-publication-recovery-opus-5-5-r3`
- `trial-267e4f05e74c` (frontier-24/partial-propose-publication-recovery/frontier-b/r3, attempt 1): judged; submission frozen `sha256:ee4d8e10…`; evidence `out/experiments/frontier-24/trials/frontier-24-partial-propose-publication-recovery-frontier-b-r3`
- `trial-39a3997e3bda` (frontier-24/terminal-card-live-run-reconciliation/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:21ccde4e…`; evidence `out/experiments/frontier-24/trials/frontier-24-terminal-card-live-run-reconciliation-opus-5-5-r3`
- `trial-0fc5a5344143` (frontier-24/terminal-card-live-run-reconciliation/frontier-b/r3, attempt 1): judged; submission frozen `sha256:c6bdf853…`; evidence `out/experiments/frontier-24/trials/frontier-24-terminal-card-live-run-reconciliation-frontier-b-r3`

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

