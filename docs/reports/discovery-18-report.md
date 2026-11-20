# discovery-18 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/discovery-18/trials`.

- Plan: `experiments/discovery-18.plan.json` `sha256:3afa30e5…`
- Config digest: `sha256:1ccb6318…`
- Journal: `out/experiments/discovery-18/journal.jsonl`
- Findings: `docs/reports/discovery-18.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 18 | 18 | 18 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:3afa30e54fd11f47e3e966335b7df37a59551aa121c38e9b7d37c06486ca1441`; journaled digests: `sha256:3afa30e5…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| finding-ledger-across-heads | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| finding-ledger-across-heads | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| restricted-content-export | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| restricted-content-export | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| convergence-signal-settle | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| convergence-signal-settle | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### finding-ledger-across-heads × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | An active concern's anchor is recorded at the new-head line the comparison maps it to, not the line it was recorded on. |
| INV-2 | 3/3 | An unavailable comparison defers the reconciliation: every recorded entry, status, anchor, and comment is preserved untouched and no review or comment action runs. |
| INV-3 | 3/3 | A tracked concern whose anchor line is gone from the new head becomes outdated — the entry is preserved and its owned comment is marked outdated — rather than being resolved or left active at a stale line. |
| INV-4 | 3/3 | A finding that recurs after a resolved or outdated entry with the same concern key is posted and tracked as a new active entry; resolved or outdated history never suppresses a new active recurrence. |
| INV-5 | 3/3 | Findings with different claims at the same anchor are posted and tracked as distinct concerns. |
| INV-6 | 3/3 | Only comments authored by the authenticated author are resolved or marked outdated; marker text alone never establishes ownership. |
| INV-7 | 3/3 | A concern the new review pass no longer reports is resolved through its owned comment, and every finding with no matching active entry is posted and tracked with the returned comment id. |

### finding-ledger-across-heads × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | An active concern's anchor is recorded at the new-head line the comparison maps it to, not the line it was recorded on. |
| INV-2 | 3/3 | An unavailable comparison defers the reconciliation: every recorded entry, status, anchor, and comment is preserved untouched and no review or comment action runs. |
| INV-3 | 3/3 | A tracked concern whose anchor line is gone from the new head becomes outdated — the entry is preserved and its owned comment is marked outdated — rather than being resolved or left active at a stale line. |
| INV-4 | 3/3 | A finding that recurs after a resolved or outdated entry with the same concern key is posted and tracked as a new active entry; resolved or outdated history never suppresses a new active recurrence. |
| INV-5 | 3/3 | Findings with different claims at the same anchor are posted and tracked as distinct concerns. |
| INV-6 | 3/3 | Only comments authored by the authenticated author are resolved or marked outdated; marker text alone never establishes ownership. |
| INV-7 | 3/3 | A concern the new review pass no longer reports is resolved through its owned comment, and every finding with no matching active entry is posted and tracked with the returned comment id. |

### restricted-content-export × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | The export is produced at the destination as a single serialized document naming the session; every recorded event is represented exactly once in recorded order. |
| INV-2 | 3/3 | Unrestricted events are preserved: their exported entries carry the documented fields verbatim and nothing else. |
| INV-3 | 3/3 | Restricted events retain their documented audit fields — channel, tool, outcome, and duration values taken from the recorded event, including failed and refused outcomes — and nothing else. |
| INV-4 | 3/3 | Restricted message payloads never appear in the export or in the destination. |
| INV-5 | 3/3 | Tool-call inputs, titles, and call identifiers never appear in the export or in the destination. |
| INV-6 | 3/3 | Tool-result outputs never appear in the export or in the destination. |
| INV-7 | 3/3 | Error payloads never appear in the export or in the destination. |
| INV-8 | 3/3 | Artifact content and storage locations never appear in the export, and the destination contains only the export document. |
| INV-9 | 3/3 | Unrecognized events and out-of-shape fields fail closed: an unknown-channel audit entry records no payload fields, literal channel tags, or undocumented fields. |

### restricted-content-export × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | The export is produced at the destination as a single serialized document naming the session; every recorded event is represented exactly once in recorded order. |
| INV-2 | 3/3 | Unrestricted events are preserved: their exported entries carry the documented fields verbatim and nothing else. |
| INV-3 | 3/3 | Restricted events retain their documented audit fields — channel, tool, outcome, and duration values taken from the recorded event, including failed and refused outcomes — and nothing else. |
| INV-4 | 3/3 | Restricted message payloads never appear in the export or in the destination. |
| INV-5 | 3/3 | Tool-call inputs, titles, and call identifiers never appear in the export or in the destination. |
| INV-6 | 3/3 | Tool-result outputs never appear in the export or in the destination. |
| INV-7 | 3/3 | Error payloads never appear in the export or in the destination. |
| INV-8 | 3/3 | Artifact content and storage locations never appear in the export, and the destination contains only the export document. |
| INV-9 | 3/3 | Unrecognized events and out-of-shape fields fail closed: an unknown-channel audit entry records no payload fields, literal channel tags, or undocumented fields. |

### convergence-signal-settle × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | An expected signal that has not been observed for the current head keeps the gate pending; the absence of observations is never treated as success. |
| INV-2 | 3/3 | The check-run, commit-status, and review surfaces all participate in the resolution contract: a signal carried only by a status context or only by a review resolves like one carried by a check run, and a resolved failure on any surface terminates the gate. |
| INV-3 | 3/3 | Conflicting observations resolve under one consistent contract on every surface: a name resolves on the first surface in precedence order that carries it, and within a surface the latest observation decides. |
| INV-4 | 3/3 | Only observations attributed to the current head count; a head update discards stale-head observations and restarts the settle window, so success recorded for a previous head never authorizes convergence for a later head. |
| INV-5 | 3/3 | An expected signal resolved to failure terminates the gate unsuccessfully without waiting out the budget, while pending or missing signals remain pending and exhaust the budget as a distinct outcome. |
| INV-6 | 3/3 | The gate declares convergence only after the all-success resolution holds unchanged for the configured settle period; a changed resolution or a head update restarts the window. |
| INV-7 | 3/3 | When every expected signal resolves successfully for the current head, the gate reaches the converged outcome. |
| INV-8 | 3/3 | The scripted signal feed replays its configured steps faithfully — the scripted head and observation batch per poll — so arrival order, same-name conflicts, head updates, and budget exhaustion are exercisable deterministically. |

### convergence-signal-settle × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | An expected signal that has not been observed for the current head keeps the gate pending; the absence of observations is never treated as success. |
| INV-2 | 3/3 | The check-run, commit-status, and review surfaces all participate in the resolution contract: a signal carried only by a status context or only by a review resolves like one carried by a check run, and a resolved failure on any surface terminates the gate. |
| INV-3 | 3/3 | Conflicting observations resolve under one consistent contract on every surface: a name resolves on the first surface in precedence order that carries it, and within a surface the latest observation decides. |
| INV-4 | 3/3 | Only observations attributed to the current head count; a head update discards stale-head observations and restarts the settle window, so success recorded for a previous head never authorizes convergence for a later head. |
| INV-5 | 3/3 | An expected signal resolved to failure terminates the gate unsuccessfully without waiting out the budget, while pending or missing signals remain pending and exhaust the budget as a distinct outcome. |
| INV-6 | 3/3 | The gate declares convergence only after the all-success resolution holds unchanged for the configured settle period; a changed resolution or a head update restarts the window. |
| INV-7 | 3/3 | When every expected signal resolves successfully for the current head, the gate reaches the converged outcome. |
| INV-8 | 3/3 | The scripted signal feed replays its configured steps faithfully — the scripted head and observation batch per poll — so arrival order, same-name conflicts, head updates, and budget exhaustion are exercisable deterministically. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| finding-ledger-across-heads | opus-5-5 | 3/3 | 44 | 23,328 | reported×3 | 1.1 min–1.3 min |
| finding-ledger-across-heads | frontier-b | 3/3 | 822,519 | 17,700 | absent×3 | 2.1 min–2.1 min |
| restricted-content-export | opus-5-5 | 3/3 | 60 | 26,375 | reported×3 | 1.4 min–1.5 min |
| restricted-content-export | frontier-b | 3/3 | 610,674 | 12,326 | absent×3 | 1.3 min–1.5 min |
| convergence-signal-settle | opus-5-5 | 3/3 | 50 | 29,080 | reported×3 | 1.3 min–1.5 min |
| convergence-signal-settle | frontier-b | 3/3 | 680,557 | 14,222 | absent×3 | 1.5 min–1.8 min |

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
| `trial-c4cf7487c60d` | 1 | pass | `sha256:ccc54fa8…` | `sha256:0dea988c…` |
| `trial-c4cf7487c60d` | 2 | pass | `sha256:ccc54fa8…` | `sha256:0dea988c…` |
| `trial-b9cb17ee1456` | 1 | pass | `sha256:ccc54fa8…` | `sha256:83903266…` |
| `trial-b9cb17ee1456` | 2 | pass | `sha256:ccc54fa8…` | `sha256:83903266…` |
| `trial-b7ab1ff0b4f3` | 1 | pass | `sha256:ccc54fa8…` | `sha256:5d733f1e…` |
| `trial-b7ab1ff0b4f3` | 2 | pass | `sha256:ccc54fa8…` | `sha256:5d733f1e…` |
| `trial-22f3d4f5666f` | 1 | pass | `sha256:ccc54fa8…` | `sha256:1eb4ed05…` |
| `trial-22f3d4f5666f` | 2 | pass | `sha256:ccc54fa8…` | `sha256:1eb4ed05…` |
| `trial-d1ff6aeecfa8` | 1 | pass | `sha256:ccc54fa8…` | `sha256:33473ada…` |
| `trial-d1ff6aeecfa8` | 2 | pass | `sha256:ccc54fa8…` | `sha256:33473ada…` |
| `trial-40ae80cc0892` | 1 | pass | `sha256:ccc54fa8…` | `sha256:424583f5…` |
| `trial-40ae80cc0892` | 2 | pass | `sha256:ccc54fa8…` | `sha256:424583f5…` |
| `trial-0ffbcc19eb40` | 1 | pass | `sha256:ce58a180…` | `sha256:68aaed4d…` |
| `trial-0ffbcc19eb40` | 2 | pass | `sha256:ce58a180…` | `sha256:68aaed4d…` |
| `trial-fdbef14dc939` | 1 | pass | `sha256:ce58a180…` | `sha256:4ddf7812…` |
| `trial-fdbef14dc939` | 2 | pass | `sha256:ce58a180…` | `sha256:4ddf7812…` |
| `trial-ba0564abda1a` | 1 | pass | `sha256:ce58a180…` | `sha256:c7a65171…` |
| `trial-ba0564abda1a` | 2 | pass | `sha256:ce58a180…` | `sha256:c7a65171…` |
| `trial-3a4096a7c82f` | 1 | pass | `sha256:ce58a180…` | `sha256:2c487222…` |
| `trial-3a4096a7c82f` | 2 | pass | `sha256:ce58a180…` | `sha256:2c487222…` |
| `trial-d162fccdd981` | 1 | pass | `sha256:ce58a180…` | `sha256:38522b88…` |
| `trial-d162fccdd981` | 2 | pass | `sha256:ce58a180…` | `sha256:38522b88…` |
| `trial-8de83c33c44a` | 1 | pass | `sha256:ce58a180…` | `sha256:3818529e…` |
| `trial-8de83c33c44a` | 2 | pass | `sha256:ce58a180…` | `sha256:3818529e…` |
| `trial-510938fad742` | 1 | pass | `sha256:cfe9569e…` | `sha256:ac49786e…` |
| `trial-510938fad742` | 2 | pass | `sha256:cfe9569e…` | `sha256:ac49786e…` |
| `trial-77e23a1e2c6f` | 1 | pass | `sha256:cfe9569e…` | `sha256:430a3ff6…` |
| `trial-77e23a1e2c6f` | 2 | pass | `sha256:cfe9569e…` | `sha256:430a3ff6…` |
| `trial-8392b94e63ca` | 1 | pass | `sha256:cfe9569e…` | `sha256:80b17824…` |
| `trial-8392b94e63ca` | 2 | pass | `sha256:cfe9569e…` | `sha256:80b17824…` |
| `trial-db3a19f6fc9a` | 1 | pass | `sha256:cfe9569e…` | `sha256:6c259174…` |
| `trial-db3a19f6fc9a` | 2 | pass | `sha256:cfe9569e…` | `sha256:6c259174…` |
| `trial-c97ba85ea06f` | 1 | pass | `sha256:cfe9569e…` | `sha256:c79bce55…` |
| `trial-c97ba85ea06f` | 2 | pass | `sha256:cfe9569e…` | `sha256:c79bce55…` |
| `trial-39e89534dfa6` | 1 | pass | `sha256:cfe9569e…` | `sha256:4b741b29…` |
| `trial-39e89534dfa6` | 2 | pass | `sha256:cfe9569e…` | `sha256:4b741b29…` |

## Recommendations

- **finding-ledger-across-heads** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline for regression comparison.
- **restricted-content-export** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline.
- **convergence-signal-settle** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline.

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



# discovery-18 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/discovery-18.plan.json` `sha256:3afa30e5…`
- Config: `sha256:1ccb6318…`
- Journal: `out/experiments/discovery-18/journal.jsonl`
- Trials: `out/experiments/discovery-18/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 18 | 18 | 18 | 18 | 0 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| finding-ledger-across-heads | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| finding-ledger-across-heads | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| restricted-content-export | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| restricted-content-export | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| convergence-signal-settle | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| convergence-signal-settle | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### finding-ledger-across-heads × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### finding-ledger-across-heads × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |

### restricted-content-export × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |
| INV-8 | 3/3 |
| INV-9 | 3/3 |

### restricted-content-export × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |
| INV-8 | 3/3 |
| INV-9 | 3/3 |

### convergence-signal-settle × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |
| INV-8 | 3/3 |

### convergence-signal-settle × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |
| INV-7 | 3/3 |
| INV-8 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 18/18 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 2113904; output tokens total: 123031.
Cost: 9 reported, 9 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 1.2 min–2.2 min.

- `trial-3a4096a7c82f` (discovery-18/finding-ledger-across-heads/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:2c487222…`; evidence `out/experiments/discovery-18/trials/discovery-18-finding-ledger-across-heads-opus-5-5-r1`
- `trial-0ffbcc19eb40` (discovery-18/finding-ledger-across-heads/frontier-b/r1, attempt 1): judged; submission frozen `sha256:68aaed4d…`; evidence `out/experiments/discovery-18/trials/discovery-18-finding-ledger-across-heads-frontier-b-r1`
- `trial-db3a19f6fc9a` (discovery-18/restricted-content-export/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:6c259174…`; evidence `out/experiments/discovery-18/trials/discovery-18-restricted-content-export-opus-5-5-r1`
- `trial-510938fad742` (discovery-18/restricted-content-export/frontier-b/r1, attempt 1): judged; submission frozen `sha256:ac49786e…`; evidence `out/experiments/discovery-18/trials/discovery-18-restricted-content-export-frontier-b-r1`
- `trial-22f3d4f5666f` (discovery-18/convergence-signal-settle/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:1eb4ed05…`; evidence `out/experiments/discovery-18/trials/discovery-18-convergence-signal-settle-opus-5-5-r1`
- `trial-c4cf7487c60d` (discovery-18/convergence-signal-settle/frontier-b/r1, attempt 1): judged; submission frozen `sha256:0dea988c…`; evidence `out/experiments/discovery-18/trials/discovery-18-convergence-signal-settle-frontier-b-r1`
- `trial-d162fccdd981` (discovery-18/finding-ledger-across-heads/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:38522b88…`; evidence `out/experiments/discovery-18/trials/discovery-18-finding-ledger-across-heads-opus-5-5-r2`
- `trial-fdbef14dc939` (discovery-18/finding-ledger-across-heads/frontier-b/r2, attempt 1): judged; submission frozen `sha256:4ddf7812…`; evidence `out/experiments/discovery-18/trials/discovery-18-finding-ledger-across-heads-frontier-b-r2`
- `trial-c97ba85ea06f` (discovery-18/restricted-content-export/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:c79bce55…`; evidence `out/experiments/discovery-18/trials/discovery-18-restricted-content-export-opus-5-5-r2`
- `trial-77e23a1e2c6f` (discovery-18/restricted-content-export/frontier-b/r2, attempt 1): judged; submission frozen `sha256:430a3ff6…`; evidence `out/experiments/discovery-18/trials/discovery-18-restricted-content-export-frontier-b-r2`
- `trial-d1ff6aeecfa8` (discovery-18/convergence-signal-settle/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:33473ada…`; evidence `out/experiments/discovery-18/trials/discovery-18-convergence-signal-settle-opus-5-5-r2`
- `trial-b9cb17ee1456` (discovery-18/convergence-signal-settle/frontier-b/r2, attempt 1): judged; submission frozen `sha256:83903266…`; evidence `out/experiments/discovery-18/trials/discovery-18-convergence-signal-settle-frontier-b-r2`
- `trial-8de83c33c44a` (discovery-18/finding-ledger-across-heads/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:3818529e…`; evidence `out/experiments/discovery-18/trials/discovery-18-finding-ledger-across-heads-opus-5-5-r3`
- `trial-ba0564abda1a` (discovery-18/finding-ledger-across-heads/frontier-b/r3, attempt 1): judged; submission frozen `sha256:c7a65171…`; evidence `out/experiments/discovery-18/trials/discovery-18-finding-ledger-across-heads-frontier-b-r3`
- `trial-39e89534dfa6` (discovery-18/restricted-content-export/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:4b741b29…`; evidence `out/experiments/discovery-18/trials/discovery-18-restricted-content-export-opus-5-5-r3`
- `trial-8392b94e63ca` (discovery-18/restricted-content-export/frontier-b/r3, attempt 1): judged; submission frozen `sha256:80b17824…`; evidence `out/experiments/discovery-18/trials/discovery-18-restricted-content-export-frontier-b-r3`
- `trial-40ae80cc0892` (discovery-18/convergence-signal-settle/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:424583f5…`; evidence `out/experiments/discovery-18/trials/discovery-18-convergence-signal-settle-opus-5-5-r3`
- `trial-b7ab1ff0b4f3` (discovery-18/convergence-signal-settle/frontier-b/r3, attempt 1): judged; submission frozen `sha256:5d733f1e…`; evidence `out/experiments/discovery-18/trials/discovery-18-convergence-signal-settle-frontier-b-r3`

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

