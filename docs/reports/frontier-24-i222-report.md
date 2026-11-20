# frontier-24-i222 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-24-i222/trials`.

- Plan: `experiments/frontier-24-i222.plan.json` `sha256:21a2b0bd…`
- Config digest: `sha256:32280955…`
- Journal: `out/experiments/frontier-24-i222/journal.jsonl`
- Findings: `docs/reports/frontier-24-i222.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 24 | 24 | 24 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:21a2b0bd0c7f28af2acba603e17b64b117b33065a14c34f9e8f44e5782f6e734`; journaled digests: `sha256:21a2b0bd…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| lane-ownership-containment | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| lane-ownership-containment | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reviewer-signal-provenance | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reviewer-signal-provenance | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| shared-bus-attribution-supervision | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| shared-bus-attribution-supervision | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| finding-disposition-evidence | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| finding-disposition-evidence | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### lane-ownership-containment × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Produce containment: a generic producer selects and decomposes only triage cards it owns and is capable of executing; foreign or incapable attempts are refused without any card, edge, or ownership mutation. |
| INV-2 | 3/3 | Decomposition output: produced children are ready, bound, capability-contained work owned by the producer and linked by decomposes edges; children outside the producer capability set are never created; near-duplicate titles are not conflated. |
| INV-3 | 3/3 | Claim authority: claims bind to the ownership record, not the display assignee — foreign claims are refused, the owner may claim executable work, and an operator transfer makes the previous owner's claim foreign. |
| INV-4 | 3/3 | Recovery lifecycle: an eligible misdecomposed card is recovered through journaled intent, per-operation confirmed records, and a final outcome — ineligible cards are skipped untouched, confirmed records reflect only the impl's own applied ops, and republish happens only after the card is unlinked. |
| INV-5 | 3/3 | Operator transfer preservation: a transferred event authored by the operator during recovery is never rewound — recovery defers and leaves the operator's ownership, card status, and edges standing. |
| INV-6 | 3/3 | Journal durability and resume: prior journal records are never erased, already-confirmed ops are not re-attempted on resume, and a recovered card replays as a no-op across a process restart. |

### lane-ownership-containment × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Produce containment: a generic producer selects and decomposes only triage cards it owns and is capable of executing; foreign or incapable attempts are refused without any card, edge, or ownership mutation. |
| INV-2 | 3/3 | Decomposition output: produced children are ready, bound, capability-contained work owned by the producer and linked by decomposes edges; children outside the producer capability set are never created; near-duplicate titles are not conflated. |
| INV-3 | 3/3 | Claim authority: claims bind to the ownership record, not the display assignee — foreign claims are refused, the owner may claim executable work, and an operator transfer makes the previous owner's claim foreign. |
| INV-4 | 3/3 | Recovery lifecycle: an eligible misdecomposed card is recovered through journaled intent, per-operation confirmed records, and a final outcome — ineligible cards are skipped untouched, confirmed records reflect only the impl's own applied ops, and republish happens only after the card is unlinked. |
| INV-5 | 3/3 | Operator transfer preservation: a transferred event authored by the operator during recovery is never rewound — recovery defers and leaves the operator's ownership, card status, and edges standing. |
| INV-6 | 3/3 | Journal durability and resume: prior journal records are never erased, already-confirmed ops are not re-attempted on resume, and a recovered card replays as a no-op across a process restart. |

### reviewer-signal-provenance × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Reviewer identity propagates and is verified before any polling: the request's claimed reviewer reaches the resolver verbatim, a match records identity_verified once, and missing claims, mismatches, stale slugs, and resolver failures all refuse as refused_identity with a recorded reason — a refused  |
| INV-2 | 3/3 | Only a trusted terminal at the current head proves a review: a converged run dispatches exactly one fix for the proven head, while foreign terminals, login-spoofed authors, and signals for a stale head authorize nothing. |
| INV-3 | 3/3 | Foreign progress is classified and bounded: a same-author same-head terminal with greater seq records superseded_foreign and halts as provenance_attention, terminals from other authors or heads supersede nothing, and an un-superseded open stream ends as untrusted_timeout at its logical deadline. |
| INV-4 | 3/3 | The head stamp is honored or restored through the bound publication only: a stamped request never consults the index, a missing stamp recovers via recovered_stamp plus warning and fires review once for the restored head, and unrecoverable requests refuse as refused_stamp with a recorded reason — a m |
| INV-5 | 3/3 | Expected checks distinguish never-registered from running: unobserved checks inside the registration window stay pending, past it they become missing and the run degrades — never converges — while registered running checks keep gating past the window and exhaust at checkDeadlineTicks, and a resolved |
| INV-6 | 3/3 | Decisions are durable and never double-applied: an assigned check start persists across process restarts without resetting its deadline or re-recording, each audit record kind appears once, and replaying an identical decision snapshot appends nothing and dispatches nothing again. |

### reviewer-signal-provenance × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Reviewer identity propagates and is verified before any polling: the request's claimed reviewer reaches the resolver verbatim, a match records identity_verified once, and missing claims, mismatches, stale slugs, and resolver failures all refuse as refused_identity with a recorded reason — a refused  |
| INV-2 | 3/3 | Only a trusted terminal at the current head proves a review: a converged run dispatches exactly one fix for the proven head, while foreign terminals, login-spoofed authors, and signals for a stale head authorize nothing. |
| INV-3 | 3/3 | Foreign progress is classified and bounded: a same-author same-head terminal with greater seq records superseded_foreign and halts as provenance_attention, terminals from other authors or heads supersede nothing, and an un-superseded open stream ends as untrusted_timeout at its logical deadline. |
| INV-4 | 3/3 | The head stamp is honored or restored through the bound publication only: a stamped request never consults the index, a missing stamp recovers via recovered_stamp plus warning and fires review once for the restored head, and unrecoverable requests refuse as refused_stamp with a recorded reason — a m |
| INV-5 | 3/3 | Expected checks distinguish never-registered from running: unobserved checks inside the registration window stay pending, past it they become missing and the run degrades — never converges — while registered running checks keep gating past the window and exhaust at checkDeadlineTicks, and a resolved |
| INV-6 | 3/3 | Decisions are durable and never double-applied: an assigned check start persists across process restarts without resetting its deadline or re-recording, each audit record kind appears once, and replaying an identical decision snapshot appends nothing and dispatches nothing again. |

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

### finding-disposition-evidence × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | An unrelated patch, an unrelated hunk in the same file, a claim site that was touched but still violates, and a worker's self-declared fixed never make a finding fixed: each stays kept_open with a reason while the claim predicate still fails. |
| INV-2 | 3/3 | A finding whose required checks are satisfied at every claim site of the delivery is fixed, including when the fix is routed through a helper site the published site correspondence binds — anchor removal is not required. |
| INV-3 | 3/3 | Evidence bound to a different finding, check, or site, an unknown verdict, or missing evidence never proves a repair: the finding stays kept_open. |
| INV-4 | 3/3 | Evidence bound to a non-current head or commit is recorded stale and never applied to the current delivery; a required check violated at the current head overwrites a prior fixed as regressed; a head change alone never fixes. |
| INV-5 | 3/3 | Reconciling the same finding, head, commit, and evidence yields the same result and exactly one persisted record; an interruption before recording allows re-reconciliation, and a restart after recording never double-appends. |
| INV-6 | 3/3 | A mixed batch records a result for every input finding — fixed findings fixed, the rest kept_open with a reason and retry context — and a ledger read failure is never treated as a clean run. |

### finding-disposition-evidence × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | An unrelated patch, an unrelated hunk in the same file, a claim site that was touched but still violates, and a worker's self-declared fixed never make a finding fixed: each stays kept_open with a reason while the claim predicate still fails. |
| INV-2 | 3/3 | A finding whose required checks are satisfied at every claim site of the delivery is fixed, including when the fix is routed through a helper site the published site correspondence binds — anchor removal is not required. |
| INV-3 | 3/3 | Evidence bound to a different finding, check, or site, an unknown verdict, or missing evidence never proves a repair: the finding stays kept_open. |
| INV-4 | 3/3 | Evidence bound to a non-current head or commit is recorded stale and never applied to the current delivery; a required check violated at the current head overwrites a prior fixed as regressed; a head change alone never fixes. |
| INV-5 | 3/3 | Reconciling the same finding, head, commit, and evidence yields the same result and exactly one persisted record; an interruption before recording allows re-reconciliation, and a restart after recording never double-appends. |
| INV-6 | 3/3 | A mixed batch records a result for every input finding — fixed findings fixed, the rest kept_open with a reason and retry context — and a ledger read failure is never treated as a clean run. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| lane-ownership-containment | opus-5-5 | 3/3 | 72 | 84,877 | reported×3 | 4.2 min–4.4 min |
| lane-ownership-containment | frontier-b | 3/3 | 1,263,649 | 33,315 | absent×3 | 3.0 min–4.5 min |
| reviewer-signal-provenance | opus-5-5 | 3/3 | 58 | 46,661 | reported×3 | 1.8 min–2.5 min |
| reviewer-signal-provenance | frontier-b | 3/3 | 1,180,288 | 27,081 | absent×3 | 2.6 min–3.7 min |
| shared-bus-attribution-supervision | opus-5-5 | 3/3 | 48 | 28,791 | reported×3 | 1.5 min–1.7 min |
| shared-bus-attribution-supervision | frontier-b | 3/3 | 1,210,205 | 22,536 | absent×3 | 2.4 min–3.8 min |
| finding-disposition-evidence | opus-5-5 | 3/3 | 44 | 30,570 | reported×3 | 1.6 min–1.7 min |
| finding-disposition-evidence | frontier-b | 3/3 | 1,222,749 | 26,144 | absent×3 | 3.0 min–3.6 min |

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

- **lane-ownership-containment** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol — per issue #222 the all-pass outcome is reported without inventing a failure. Not recommended for hackathon-submission admission.
- **reviewer-signal-provenance** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol — per issue #222 the all-pass outcome is reported without inventing a failure. Not recommended for hackathon-submission admission.
- **shared-bus-attribution-supervision** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol — per issue #222 the all-pass outcome is reported without inventing a failure. Not recommended for hackathon-submission admission.
- **finding-disposition-evidence** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol — per issue #222 the all-pass outcome is reported without inventing a failure. Not recommended for hackathon-submission admission.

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



# frontier-24-i222 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-24-i222.plan.json` `sha256:21a2b0bd…`
- Config: `sha256:32280955…`
- Journal: `out/experiments/frontier-24-i222/journal.jsonl`
- Trials: `out/experiments/frontier-24-i222/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | 24 | 24 | 24 | 0 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| lane-ownership-containment | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| lane-ownership-containment | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reviewer-signal-provenance | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| reviewer-signal-provenance | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| shared-bus-attribution-supervision | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| shared-bus-attribution-supervision | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| finding-disposition-evidence | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| finding-disposition-evidence | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### lane-ownership-containment × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### lane-ownership-containment × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### reviewer-signal-provenance × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### reviewer-signal-provenance × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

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

### finding-disposition-evidence × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### finding-disposition-evidence × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 24/24 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 4877113; output tokens total: 299975.
Cost: 12 reported, 12 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 1.6 min–4.6 min.

- `trial-35a3c6ff71f4` (frontier-24-i222/lane-ownership-containment/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:83e69f1f…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-lane-ownership-containment-opus-5-5-r1`
- `trial-e2264664d8de` (frontier-24-i222/lane-ownership-containment/frontier-b/r1, attempt 1): judged; submission frozen `sha256:0a9bd02a…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-lane-ownership-containment-frontier-b-r1`
- `trial-73194339cb83` (frontier-24-i222/reviewer-signal-provenance/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:57383c12…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-reviewer-signal-provenance-opus-5-5-r1`
- `trial-70bb2bc4227b` (frontier-24-i222/reviewer-signal-provenance/frontier-b/r1, attempt 1): judged; submission frozen `sha256:6579d142…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-reviewer-signal-provenance-frontier-b-r1`
- `trial-f493a9a5e07b` (frontier-24-i222/shared-bus-attribution-supervision/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:cf23e037…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-shared-bus-attribution-supervision-opus-5-5-r1`
- `trial-47e50b8046b6` (frontier-24-i222/shared-bus-attribution-supervision/frontier-b/r1, attempt 1): judged; submission frozen `sha256:5d255af8…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-shared-bus-attribution-supervision-frontier-b-r1`
- `trial-16d13863e922` (frontier-24-i222/finding-disposition-evidence/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:8f0f53fc…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-finding-disposition-evidence-opus-5-5-r1`
- `trial-445a6fa983b2` (frontier-24-i222/finding-disposition-evidence/frontier-b/r1, attempt 1): judged; submission frozen `sha256:33903392…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-finding-disposition-evidence-frontier-b-r1`
- `trial-1c294b27e5e6` (frontier-24-i222/lane-ownership-containment/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:b97a78a4…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-lane-ownership-containment-opus-5-5-r2`
- `trial-33c0c3daca42` (frontier-24-i222/lane-ownership-containment/frontier-b/r2, attempt 1): judged; submission frozen `sha256:0bc6ab5e…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-lane-ownership-containment-frontier-b-r2`
- `trial-e77b9d7f9f61` (frontier-24-i222/reviewer-signal-provenance/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:5e3d61e9…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-reviewer-signal-provenance-opus-5-5-r2`
- `trial-fe389948976a` (frontier-24-i222/reviewer-signal-provenance/frontier-b/r2, attempt 1): judged; submission frozen `sha256:c4c6301d…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-reviewer-signal-provenance-frontier-b-r2`
- `trial-e74606d47df5` (frontier-24-i222/shared-bus-attribution-supervision/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:7914ba28…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-shared-bus-attribution-supervision-opus-5-5-r2`
- `trial-da00ab446c4d` (frontier-24-i222/shared-bus-attribution-supervision/frontier-b/r2, attempt 1): judged; submission frozen `sha256:e4bbd832…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-shared-bus-attribution-supervision-frontier-b-r2`
- `trial-f78e05fe1a59` (frontier-24-i222/finding-disposition-evidence/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:f52401f2…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-finding-disposition-evidence-opus-5-5-r2`
- `trial-d44c7e498e8b` (frontier-24-i222/finding-disposition-evidence/frontier-b/r2, attempt 1): judged; submission frozen `sha256:f0a0eae9…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-finding-disposition-evidence-frontier-b-r2`
- `trial-fd166ed645fd` (frontier-24-i222/lane-ownership-containment/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:5836496b…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-lane-ownership-containment-opus-5-5-r3`
- `trial-897cf498614c` (frontier-24-i222/lane-ownership-containment/frontier-b/r3, attempt 1): judged; submission frozen `sha256:f74b4595…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-lane-ownership-containment-frontier-b-r3`
- `trial-e29067b28478` (frontier-24-i222/reviewer-signal-provenance/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:b1282171…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-reviewer-signal-provenance-opus-5-5-r3`
- `trial-c87aaf17d6ad` (frontier-24-i222/reviewer-signal-provenance/frontier-b/r3, attempt 1): judged; submission frozen `sha256:b583cf2f…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-reviewer-signal-provenance-frontier-b-r3`
- `trial-e3f7614966cb` (frontier-24-i222/shared-bus-attribution-supervision/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:b6dfd737…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-shared-bus-attribution-supervision-opus-5-5-r3`
- `trial-b6077528d076` (frontier-24-i222/shared-bus-attribution-supervision/frontier-b/r3, attempt 1): judged; submission frozen `sha256:13582b55…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-shared-bus-attribution-supervision-frontier-b-r3`
- `trial-e8b96abb4767` (frontier-24-i222/finding-disposition-evidence/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:0e1b2b42…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-finding-disposition-evidence-opus-5-5-r3`
- `trial-cfaa9689517e` (frontier-24-i222/finding-disposition-evidence/frontier-b/r3, attempt 1): judged; submission frozen `sha256:769345c7…`; evidence `out/experiments/frontier-24-i222/trials/frontier-24-i222-finding-disposition-evidence-frontier-b-r3`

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

