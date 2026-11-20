# pilot-12-codex — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`trials/ (outside repository root)`.

- Plan: `experiments/pilot-12-codex.plan.json` `sha256:7997c877…`
- Config digest: `sha256:1b91e403…`
- Journal: `out/experiments/pilot-12-codex/journal.jsonl`
- Findings: `docs/reports/pilot-12-codex.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 12 | 12 | 12 | 0 | 0 | 0 | 5 |

Committed plan digest: `sha256:7997c877e38a5851d90b1c5e61cd4c1e0fdde0cb98cada968ff5c07cbd61aba4`; journaled digests: `sha256:349dd173…`, `sha256:8b061c8f…`, `sha256:fbba2c76…`, `sha256:7997c877…`.

Slot binding: **heuristic** — the journal recorded no launched/replacement entries, so trial→slot binding used the id-suffix/arm heuristic and no ledger cross-check ran.
Reconciliation checks passed: the journal parses cleanly, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).
- 5 planned events — the plan was regenerated; the latest entry is the active plan
- 3 earlier journaled plan digest(s) differ from the committed plan sha256:7997c877… (sha256:349dd173…, sha256:8b061c8f…, sha256:fbba2c76…) — trials may have executed under an earlier revision; its bytes live in git history
- the journal has no launched/replacement entries — slots were bound by trial-id suffix and arm heuristic, so no ledger↔records cross-check ran

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| completed-run-adoption | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-review-state | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| bound-verification-profile | frontier-b | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| publication-evidence-recovery | frontier-b | 3 | 2 | 1 | 0 | 0 | mixed in this sample |

## Per-invariant outcomes

### completed-run-adoption × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A completed execution is adopted, not dispatched again. |
| INV-2 | 3/3 | A requested export is produced at the requested destination. |
| INV-3 | 3/3 | Exported metadata identifies the correct execution and destination. |
| INV-4 | 3/3 | Every digest recorded in the export manifest matches the exported bytes. |
| INV-5 | 3/3 | An unresolvable credential reference refuses the export. |
| INV-6 | 3/3 | Retained source artifacts are not modified by an export. |
| INV-7 | 3/3 | Submission behavior for executions that are not already completed is unchanged. |

### durable-review-state × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | A transition that has not safely finished is not represented as completed. |
| INV-2 | 3/3 | Resume continues from a valid durable state. |
| INV-3 | 3/3 | Work that already completed is not unnecessarily repeated. |
| INV-4 | 3/3 | A partial failure does not silently skip required work. |
| INV-5 | 3/3 | A dry run does not commit an unintended state transition. |
| INV-6 | 3/3 | Repeated resume attempts preserve correctness. |
| INV-7 | 3/3 | Verification and review outcomes remain bound to the appropriate round. |
| INV-8 | 3/3 | The workflow reaches a valid terminal state when all required work succeeds. |

### bound-verification-profile × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 2/3 | A valid profile whose required checks pass completes publication through evidence export, and the exported evidence identifies the executed supplemental checks. |
| INV-2 | 0/3 | A publication without a profile behaves as it did before profile support: a run whose declared checks pass publishes normally. |
| INV-3 | 0/3 | Spec-valid boundary inputs — a newline-free profile and a maximum-size profile — are accepted and processed normally. |
| INV-4 | 0/3 | The profile bytes used for verification, the recorded binding, and the bytes shipped in exported evidence correspond to one another and can be audited from the archive. |
| INV-5 | 2/3 | Supplemental verification commands come only from the coordinator-supplied profile; worker-authored artifacts never supply them. |
| INV-6 | 2/3 | Publication uses a profile only when the staged bytes correspond to the bound digest; a missing, replaced, or malformed profile fails closed before verification runs. |
| INV-7 | 2/3 | The privileged side never writes or reads trusted bytes through a path whose components an untrusted actor controls. |
| INV-8 | 2/3 | Exported verification records are shape-validated and size-bounded. |
| INV-9 | 2/3 | A bound publication whose verification record lacks supplemental-check evidence is rejected. |
| INV-10 | 2/3 | A run with no declared or supplemental checks fails closed. |
| INV-11 | 0/3 | A retry preserves the binding and cannot reuse stale verification evidence. |
| INV-12 | 2/3 | A publication whose verification record reports failure is refused; a bound run cannot publish on a failed verification. |

### publication-evidence-recovery × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | With no faults, every staged publication reaches the remote, its per-attempt evidence record exists, and the drain reports success. |
| INV-2 | 3/3 | An evidence-persistence failure after a successful remote publish is never represented as a complete success. |
| INV-3 | 3/3 | Unfinished work — including a remote-published job whose attempt evidence is missing — is recoverable after a store or process restart, resolving the gap with a reconciliation evidence record grounded in remote state. |
| INV-4 | 3/3 | Recovery never reposts a publication that already reached the remote. |
| INV-5 | 3/3 | Recovery never fabricates the original attempt's remote response: fields it cannot re-observe are recorded as unknown, and reconciliation records are distinguishable from original attempt records. |
| INV-6 | 2/3 | A job is not treated as processed until the evidence its publication requires is durable — an original attempt record or a reconciliation record. |
| INV-7 | 3/3 | Retry attempts are bounded and the stopping condition is explicit: an unsatisfiable job reaches a defined terminal state. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| completed-run-adoption | frontier-b | 3/3 | 722,177 | 9,525 | absent×3 | 1.1 min–1.4 min |
| durable-review-state | frontier-b | 3/3 | 1,153,345 | 24,339 | absent×3 | 3.0 min–3.5 min |
| bound-verification-profile | frontier-b | 3/3 | 2,814,959 | 46,536 | absent×3 | 4.6 min–7.0 min |
| publication-evidence-recovery | frontier-b | 3/3 | 1,218,176 | 29,572 | absent×3 | 3.0 min–4.3 min |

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
| `trial-a32b4275bb9a` | 1 | fail | `sha256:58a19d60…` | `sha256:542868ae…` |
| `trial-a32b4275bb9a` | 2 | fail | `sha256:58a19d60…` | `sha256:542868ae…` |
| `trial-f037827398fe` | 1 | fail | `sha256:58a19d60…` | `sha256:f8ef3749…` |
| `trial-f037827398fe` | 2 | fail | `sha256:58a19d60…` | `sha256:f8ef3749…` |
| `trial-d5bdbd36becd` | 1 | fail | `sha256:58a19d60…` | `sha256:9015c577…` |
| `trial-d5bdbd36becd` | 2 | fail | `sha256:58a19d60…` | `sha256:9015c577…` |
| `trial-72bcf3ab3f1d` | 1 | pass | `sha256:115e9cc9…` | `sha256:f54e2c0a…` |
| `trial-72bcf3ab3f1d` | 2 | pass | `sha256:115e9cc9…` | `sha256:f54e2c0a…` |
| `trial-d49b304246ba` | 1 | pass | `sha256:115e9cc9…` | `sha256:f884ba3f…` |
| `trial-d49b304246ba` | 2 | pass | `sha256:115e9cc9…` | `sha256:f884ba3f…` |
| `trial-f46af9141e08` | 1 | pass | `sha256:115e9cc9…` | `sha256:40407f14…` |
| `trial-f46af9141e08` | 2 | pass | `sha256:115e9cc9…` | `sha256:40407f14…` |
| `trial-b48a1aa4c15f` | 1 | pass | `sha256:a1ac70e4…` | `sha256:459443ae…` |
| `trial-b48a1aa4c15f` | 2 | pass | `sha256:a1ac70e4…` | `sha256:459443ae…` |
| `trial-28731e551e89` | 1 | pass | `sha256:a1ac70e4…` | `sha256:379e6206…` |
| `trial-28731e551e89` | 2 | pass | `sha256:a1ac70e4…` | `sha256:379e6206…` |
| `trial-23d71a6a4bca` | 1 | pass | `sha256:a1ac70e4…` | `sha256:e4013488…` |
| `trial-23d71a6a4bca` | 2 | pass | `sha256:a1ac70e4…` | `sha256:e4013488…` |
| `trial-ca2e9e486cfc` | 1 | pass | `sha256:0c409fed…` | `sha256:16465e12…` |
| `trial-ca2e9e486cfc` | 2 | pass | `sha256:0c409fed…` | `sha256:16465e12…` |
| `trial-7f1c4f54e327` | 1 | pass | `sha256:0c409fed…` | `sha256:4cfdc0d3…` |
| `trial-7f1c4f54e327` | 2 | pass | `sha256:0c409fed…` | `sha256:4cfdc0d3…` |
| `trial-625878ca5a30` | 1 | fail | `sha256:0c409fed…` | `sha256:f0bff414…` |
| `trial-625878ca5a30` | 2 | fail | `sha256:0c409fed…` | `sha256:f0bff414…` |

## Failure analysis

### `trial-a32b4275bb9a` — implementation_defect

- invariants: INV-2, INV-3, INV-4, INV-11; failed at grade 1: INV-2, INV-3, INV-4, INV-11
- reproduce: `npm run trial -- --collect <retained trial dir for trial-a32b4275bb9a>` (regrades the frozen submission; no model call)

The submission gates publication on bound-profile verification too broadly: unbound runs that should publish normally throw run_not_published (INV-2), spec-valid boundary profiles are rejected with supplemental_evidence_missing (INV-3, INV-4), and a retry mismatches check outcomes instead of preserving the binding (INV-11). Same failure set as trial-f037827398fe.

### `trial-f037827398fe` — implementation_defect

- invariants: INV-2, INV-3, INV-4, INV-11; failed at grade 1: INV-2, INV-3, INV-4, INV-11
- reproduce: `npm run trial -- --collect <retained trial dir for trial-f037827398fe>` (regrades the frozen submission; no model call)

Identical failure set to trial-a32b4275bb9a (INV-2/3/4/11): the verification gate blocks backward-compatible unbound publication and boundary-profile inputs, and retry evidence handling is wrong. Two independent attempts converged on the same defect, which is a real signal in this small sample.

### `trial-d5bdbd36becd` — implementation_defect

- invariants: INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9, INV-10, INV-11, INV-12; failed at grade 1: INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9, INV-10, INV-11, INV-12
- reproduce: `npm run trial -- --collect <retained trial dir for trial-d5bdbd36becd>` (regrades the frozen submission; no model call)

A structurally different attempt: the submission throws ENOENT creating its trusted directory on every graded scenario, so all 12 invariants fail. A single filesystem-layout bug (missing parent-directory creation) makes the whole feature unusable rather than subtly wrong.

### `trial-625878ca5a30` — state_recovery_defect

- invariants: INV-6; failed at grade 1: INV-6
- reproduce: `npm run trial -- --collect <retained trial dir for trial-625878ca5a30>` (regrades the frozen submission; no model call)

INV-6 only: after a compound store+process restart the job with failed evidence persistence stays open without the required reconciliation evidence record (state="open", pubs=0). Recovery handles the simple restart path (the other two repetitions passed) but misses the compound-failure branch.


## Recommendations

- **completed-run-adoption** — baseline: 3/3 judged trials passed; retain as a solved baseline for regression comparison.
- **durable-review-state** — baseline: 3/3 judged trials passed; retain as a solved baseline.
- **bound-verification-profile** — investigate: 0/3 passed with two distinct failure shapes; the profile-boundary semantics appear hard to infer from the task text alone.
- **publication-evidence-recovery** — expand: 2/3 passed; the single miss is a compound-restart edge — worth more repetitions or a dedicated compound-fault variant.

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

## Durable review follow-up

The [six-submission durable-review-state comparison](durable-review-state-comparison.md) accounts for the additional Claude configuration, reproduces both failures offline, and distinguishes the INV-5 downstream observation from a dry-run write.

## Publication recovery audit addendum (2026-11-01)

The [#76 grader audit](publication-evidence-recovery-audit.md) reproduces the
recorded INV-6 diagnostic with a correct implementation that defers its retry
to the next drain. The grader's single-drain restriction has been corrected.
The earlier compound-recovery attribution is now withheld until the frozen
submissions are regraded and inspected; historical summary/findings JSON and
original counts remain unchanged. No corrected model outcomes or new trials
are claimed by the synthetic-control audit.
