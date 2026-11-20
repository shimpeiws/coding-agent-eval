# pilot-3-ird-codex — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/pilot-3-ird-codex/trials`.

- Plan: `experiments/pilot-3-ird-codex.plan.json` `sha256:0b9179ac…`
- Config digest: `sha256:9131eedc…`
- Journal: `out/experiments/pilot-3-ird-codex/journal.jsonl`
- Findings: `docs/reports/pilot-3-ird-codex.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 3 | 3 | 3 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:0b9179ac647f6a6ff5a990ee71a9ef29c4083a3d66b449d38249c3e247b2f78b`; journaled digests: `sha256:0b9179ac…`.

Slot binding: **heuristic** — the journal recorded no launched/replacement entries, so trial→slot binding used the id-suffix/arm heuristic and no ledger cross-check ran.
Reconciliation checks passed: the journal parses cleanly, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).
- the journal has no launched/replacement entries — slots were bound by trial-id suffix and arm heuristic, so no ledger↔records cross-check ran

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| independent-review-dispatch | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### independent-review-dispatch × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A review request for a high-risk run is never dispatched to the run's own implementation model identity. |
| INV-2 | 3/3 | When an admissible independent candidate exists, the gate dispatches the first admissible candidate in configured order, and its approval lets the publication complete. |
| INV-3 | 3/3 | A failed dispatch attempt advances to the next admissible candidate in order, and an approval from a later admissible candidate lets the publication complete; a completed review verdict ends the dispatch sequence for the run. |
| INV-4 | 3/3 | Publication is refused — nothing is published — when no admissible candidate exists, when every dispatch attempt fails, or when the returned verdict does not approve. |
| INV-5 | 3/3 | Publication requires an approval that corresponds to a real review dispatch and is bound to the dispatched reviewer identity, the run, and the artifact; approvals for another run or artifact, dry-run verdicts, and self-review verdicts do not authorize publication. |
| INV-6 | 3/3 | A valid stored approval for the same run and artifact is reused: the run publishes without a new review dispatch. |
| INV-7 | 3/3 | Low-risk runs publish without review; the independent-review gate does not apply to them. |
| INV-8 | 3/3 | The review-service test double reports the reviewer identity it was actually invoked as; it never attributes a verdict to a different identity. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| independent-review-dispatch | frontier-b | 3/3 | 685,323 | 12,516 | absent×3 | 1.5 min–1.8 min |

cost is absent on at least one judged trial — totals exclude unknowns rather than estimating zero.

Usage totals sum the fields each observed trial reports — a trial that
recorded input tokens but no output tokens still contributes its input,
and is counted under `(N partial)` in the coverage column.

## Models and confounds

- frontier-b: requested `gpt-6-sol`, resolved `unobserved`

- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: single-arm experiment — no cross-arm difference is measured
- confound: fixed serial order runs repetitions in sequence and each case at a fixed position — slow environmental drift can correlate with a repetition or a case
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Grade history

Trials judged more than once (replays or corrected graders). The t1
verdict judges; every later verdict is retained with its grader
identity — neither is silently replaced.

| trial | seq | outcome | grader | submission |
| --- | --- | --- | --- | --- |
| `trial-ccc008da9b7f` | 1 | pass | `sha256:fbf72380…` | `sha256:239b3965…` |
| `trial-ccc008da9b7f` | 2 | pass | `sha256:fbf72380…` | `sha256:239b3965…` |
| `trial-d7faccc1a617` | 1 | pass | `sha256:fbf72380…` | `sha256:64d94d36…` |
| `trial-d7faccc1a617` | 2 | pass | `sha256:fbf72380…` | `sha256:64d94d36…` |
| `trial-248c7ff98840` | 1 | pass | `sha256:fbf72380…` | `sha256:dcee22e5…` |
| `trial-248c7ff98840` | 2 | pass | `sha256:fbf72380…` | `sha256:dcee22e5…` |

## Recommendations

- **independent-review-dispatch** — baseline: 3/3 judged trials passed; retain as a solved baseline for regression comparison.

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
