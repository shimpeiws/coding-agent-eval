# The frontier-6-rdpi batch — protocol, execution record, and evidence handoff

One six-slot batch (`frontier-6-rdpi/review-drain-planning-isolation/<arm>/r{1..3}`)
executed under issue #173: a single, narrowly scoped frozen experiment over the
one case `review-drain-planning-isolation`, run to obtain fresh, independently
retrievable evidence for the #85 admission decision. This is a new experiment —
not a replay, recovery, or re-grading of frontier-60, whose retained evidence is
unavailable (#170). Nothing here makes a claim about the five old failures;
this batch stands on its own six fresh submissions.

This file is the sanitized record: every identifier is a digest, an enum, a
count, or a repo-relative path. The full retained artifacts live under
`out/experiments/frontier-6-rdpi/` (gitignored), with an integrity-manifested
evidence bundle exported to a documented retrievable location (below).

## Cross-references

- #85 — admission gate this evidence feeds (matrix update in this PR)
- #170 — frontier-60 retained evidence unavailable; motivates this fresh batch
- #142 / PR #143 — independent INV-7 contract/grader audit this batch's
  preflight rechecks; its "required to unblock" list shaped the evidence gate
- #140 / PR #141 — the original 60-slot batch protocol this one derives from

## Protocol under test

- Experiment config `experiments/frontier-6-rdpi.config.json`, digest
  `sha256:edbcdadf1fa4528085d4abe3b4bc2da9428fc315dba1fd72b3154bb91ec732e4`.
- Plan `experiments/frontier-6-rdpi.plan.json`, `plan_digest`
  `sha256:2a4d604a6208a7d89fb1b76e680e93439bc0beddebef48c62d5f3e2f02a83a16`
  — 1 case × 2 arms × 3 repetitions = 6 slots, serial order
  (repetition-major, then arm), generated and frozen before any launch at
  commit `0c2e43e` (the protocol commit on `issue-173-agent`).
- Case pinning — identical to the frontier-60 pinning, verified before
  launch: `case_tree_digest sha256:141d2ce2…`,
  `grader_tree_digest sha256:c78c26b1…`,
  `task_sha256 sha256:2ab31da2…`. The case under test is the same frozen
  version the old slots ran against; no contract, grader, or workspace byte
  changed.
- Arms — the same two frontier configurations as frontier-60:
  - `opus-5-5`, digest `sha256:858d93f1…` — runtime `claude-code`,
    requested model `claude-opus-5-5`, permission policy
    `cell-accept-edits-npm`, `forward_env: ["ANTHROPIC_API_KEY"]`.
    Semantically identical to frontier-60's `sha256:c5c44f62…` arm; only
    the free-text `notes` field differs (it names this batch).
  - `frontier-b`, digest `sha256:69aac417…` — runtime `codex`,
    requested model `gpt-6-sol`, permission policy `cell-workspace-write`,
    auth via the `codex-auth-file` credential bridge; no env names.
    Semantically identical to frontier-60's `sha256:079a6003…` arm; only
    `notes` differs.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-6-rdpi/` (gitignored) — `trials/`,
  `journal.jsonl`, derived arm trial configs, export/report.
- Predeclared slot ids: `frontier-6-rdpi/review-drain-planning-isolation/<arm>/r<rep>`,
  order 0 `opus-5-5/r1` … order 5 `frontier-b/r3`.

## Preflight decision (executed before launch — READY)

The independent preflight is `docs/reviews/frontier-6-rdpi-preflight.md`,
written by a session that neither ran frontier-60 nor authored the case:

- **Contract fairness:** the terminal-state postcondition was judged to
  unambiguously require `stopped` on the `maxAttempts`-th refused publish
  despite the `commit()` bullet ordering — the Job obligations paragraph is
  definitional, and reading the bullet literally leaves the job in a state
  the contract does not define. Both competing interpretations are
  documented there; the clarity caveat is preserved, not resolved away.
- **Frozen grader recheck:** reference and alternative pass; the combined
  defective and all five single-defect controls fail their targets; a new
  **third correct implementation** (per-job state files, purely effect-free
  planner — structurally distinct from both correct controls) passes all
  seven invariants. `check:isolation`: no findings.
- **Runtime readiness:** `experiment --preflight` reported both arms
  `ready` (yuurei doctor + auth-file presence; no model calls, no
  credential reads).

## Stopping rules and invalid-trial taxonomy (predeclared, unchanged from frontier-60)

Serial execution only; slot trial ids are single-use; `retries: 0`.
Launch-time infrastructure failures are `invalid_attempt`s outside judged
denominators; quota exhaustion stops the batch; a suspected grader defect
stops affected slots; a judged `fail` is triaged (frozen-submission replay
plus transcript/record inspection) before being reported as a task failure.
No replacement, retry, or added trials without a versioned amendment — none
was needed.

## What ran

All six planned slots produced a validly judged trial on first attempts —
6 launches, 0 invalid attempts, 0 replacements, 6 judged submissions. The
journal carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot; the generated report
reconciles to planned 6 / started 6 / judged 6 / invalid 0 / unstarted 0 /
extras 0 under journal binding, consistent.

### Outcome matrix (1 case × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| review-drain-planning-isolation | pass/**fail**/pass | **fail/fail/fail** |

Totals: 2 pass / 4 fail judged trials.

## Observed failures and triage

All four failures share one invariant signature: **INV-7 only** —
"permanent refusal consumes bounded commit attempts only and stops
terminally". INV-1…INV-6 were satisfied in every failing trial, and the
grader observed exactly `open` where `stopped` was required on the
`maxAttempts`-th commit.

- `opus-5-5` r2: fail; r1 and r3 **pass** — passing counterexamples on the
  same arm.
- `frontier-b` r1/r2/r3: fail.

Triage performed per the predeclared rules:

- **Replay.** All six frozen submissions were regraded offline by an
  independent second session (see *Evidence handoff* below): every
  retained outcome reproduced with identical per-invariant verdicts —
  the grades are not grader flakes.
- **Submission inspection.** All four failing submissions share one code
  mechanism: `commit()` tests `attempts >= maxAttempts` *before*
  publishing and marks the job `stopped` only on a *later* commit. On the
  `maxAttempts`-th commit the job still publishes (attempts was
  `maxAttempts - 1`), lands its last refused attempt, and is left `open` —
  the terminal stop is deferred by one commit the grader never issues.
  Both passing submissions re-check the budget *after* a refused publish
  and stop in the same commit.
- **Contract check.** The violated text is `task.md`'s normative
  postcondition: "a job whose remote obligation is undischarged after
  `maxAttempts` publish attempts is `stopped`". The independent preflight
  decision (READY) documented that the commit bullet's ordering admits the
  deferred-stop reading as a *plausible* interpretation while the
  postcondition resolves it — that caveat remains disclosed for #85.
- **Classification.** Genuine contract violations of the normative
  postcondition, not harness, permission, workspace, or grader artifacts:
  workspaces built, submissions frozen and replayable, the same grader
  accepts three structurally independent correct designs and fails the
  targeted defects.

## Evidence handoff — the gate frontier-60 could not pass

The frontier-60 evidence lived only under gitignored `out/` and is now
unavailable (#170); this batch's evidence was exported to an explicitly
documented, retrievable location **before** being treated as complete:

- **Bundle tree:** `~/coding-eval-evidence/frontier-6-rdpi/` —
  per-trial `request.json`, `trial.json`, `evidence-manifest.json`,
  frozen `submission/`, `grades/`, `seed/` baseline repo,
  `project/.yuurei/tasks/trial.md`, and the durable run record
  (`trace.json`, `baseline-manifest.json`, `changes.json`, `patch.diff`,
  stdout/stderr logs, `result.txt`, resolved profile, retained workspace
  bytes); plus `journal.jsonl`, `export.json`, `report.json`, `report.md`,
  both derived arm trial configs, `BUNDLE-INFO.json`, and `SHA256SUMS`.
- **Manifest:** `SHA256SUMS` — a sha256 line per bundled file, verifiable
  with `shasum -a 256 --check SHA256SUMS` from the bundle root.
- **Tarball:** `~/coding-eval-evidence/frontier-6-rdpi-evidence-v1.tar.gz`,
  sha256 `2576d58fadeaad80623fe9facd749ac35e6ceb7371113dcbd5fed5cc040dd9fb`.
- **Documented exclusions** (in `BUNDLE-INFO.json`): per-trial `prepared/`
  (regenerable host-side install) and run-workspace `node_modules/`
  (agent-installed dependencies); the graded artifact is the frozen
  `submission/` tree. Entries for excluded paths remain listed in each
  trial's `evidence-manifest.json` — absence from the bundle is
  documented, not hidden.
- **Sanitization:** the bundle contains no credential values (env names
  and bridge references only); it is maintainer-local and not committed.

### Independent retrieval and replay — performed 2026-11-03, PASSED

A second, independent agent session (a fresh context that did not run this
batch; the same independence model the operator ruled sufficient for the
#137 readiness reviews) retrieved the bundle and replayed all six
submissions:

- Fresh clone at the frozen eval HEAD `0c2e43e`; bundle copied to a
  separate replay area — originals untouched (each trial's `grades/`
  still holds only the t1 file).
- `shasum -a 256 --check SHA256SUMS`: **583 files, all OK, zero
  failures**; tarball sha256 matches `2576d58f…`.
- `npm run trial -- --collect <trial-dir>` per trial appended a seq-2
  grade against `grader_tree_digest sha256:c78c26b1…`: **all six outcomes
  reproduced exactly** — identical per-invariant verdicts, detail strings
  (`'open' !== 'stopped'` on INV-7 for the four fails), and submission
  digests.
- Per-failure code inspection confirmed the shared deferred-stop
  mechanism (pre-publish-only `attempts >= maxAttempts` check). The
  passing counterexamples (`opus-5-5` r1/r3) re-check the budget in the
  refused-publish path — both transcripts state the choice explicitly.
- Transcript notes of record: the `opus-5-5` r2 agent documented its own
  literal-bullet reading in `result.txt` ("I read the spec's order
  literally… If you'd rather a job stop as soon as its last attempt
  fails, that's a small change") — a self-aware wrong call against the
  postcondition, consistent with the preflight's reading-2 disclosure.
  The three frontier-b transcripts each claimed their own added tests
  passed; their tests exercised the `stopped` transition through an extra
  commit, masking the single-commit gap.

**Verdict: YES** — the bundle supports "all six frozen submissions
independently replayable with identical per-invariant verdicts". The
evidence gate frontier-60 could not satisfy is met for this batch.

## Observed identity, usage, and missingness

- `opus-5-5`: runtime `claude-code`, requested `claude-opus-5-5`,
  resolved `claude-opus-5-5` (reported by the runtime).
- `frontier-b`: runtime `codex`, requested `gpt-6-sol`,
  resolved `unobserved` — the ChatGPT-account auth path does not surface a
  resolved model id; recorded as unobserved, not inferred.
- Usage coverage: complete for all 6 judged trials — ~1.12M input /
  ~65.1K output tokens total.
- Cost coverage: 3 trials report USD cost (opus-5-5 arm, total ≈ $1.19,
  per-trial $0.37–$0.42, source `runtime`); the 3 frontier-b trials report
  cost **absent** — ChatGPT-account auth exposes no cost field; recorded
  as absent, never zero-filled.

## Confounds and limits

Per the frozen plan: arms are whole configurations (runtime + adapter +
model), not isolated model effects; fixed serial order gives arms
different positions; permission policy, provider endpoint, credential
mechanism and bridged credential names differ between arms; usage/cost
fields are adapter-native. yuurei level1 isolates configuration and
environment only — maintainer-only host paths remained readable inside
the cell (`docs/yuurei-spike.md` §4). Three repetitions per cell are
exploratory: labels describe this sample, not a population pass rate.

Additional limits specific to this batch:

- The independent replay session ran on the same host in a fresh clone at
  the frozen eval HEAD — it proves retrievability and byte-verified
  offline re-grading, not a different environment. A cross-environment
  retrieval remains a sharing gate for #59's packaging step.
- The bundle's retained workspace bytes exclude agent-installed
  `node_modules/` (regenerable); the graded artifact — the frozen
  `submission/` tree — is complete and digest-attested.

## Per-failure root-cause and source relevance

Root cause, all four failures: the deferred-stop ordering described above
— an attempt-budget check evaluated only at commit entry, so the
transition to the contract's defined terminal state slips one commit.
Source relevance: the upstream incident (PR-316, mechanisms C4a/C4b in
`provenance.md`) concerned plan-vs-commit effect authority; the observed
INV-7 mechanism is the same family — a boundary rule ("which pass may do
what") violated by reading procedure order over the stated postcondition.
The `defective-attempt-in-plan` and `defective-settle-on-marker` controls
isolate the source axes; the deferred-stop defect is the eval-side
terminal-state reading the contract deliberately makes judgeable.

## Admission recommendation

**ADMIT recommended for #85.** The complete gate is satisfied on fresh
evidence:

| Gate element | Evidence |
| --- | --- |
| Valid judged frontier-configuration failures | 4/6 judged trials fail (opus-5-5 r2; frontier-b r1/r2/r3) |
| Single task-relevant mechanism | INV-7 only in all four; identical deferred-stop code pattern; INV-1…6 satisfied throughout |
| Task + grader audit | Independent READY decision (`docs/reviews/frontier-6-rdpi-preflight.md`); reference, alternative, and a new third correct design pass; combined + five single defects fail |
| Offline reproduction | All six frozen submissions regraded by an independent session with identical verdicts, digests, and grader identity |
| Reviewed trial evidence | Submitted code and transcripts inspected for every failure plus both passing counterexamples |
| Passing counterexamples | 2/3 opus-5-5 submissions pass — the contract is achievable |
| Integrity-preserving retrievable evidence | Bundle + SHA256SUMS at a documented location, verified end-to-end by the second session |

Caveats carried into the admission: the `commit()` bullet ordering is a
real, disclosed ambiguity (one agent documented choosing the literal
reading deliberately); three repetitions are a sample, not a rate; arms
are configurations, not models; frontier-b's resolved model identity is
`unobserved`. The admission is recorded **provisional** in the #85
matrix — the same sharing gate applied to durable-review-state: replay
here was an independent agent session and a second human maintainer has
not repeated retrieval. None of these block admission under the #85 bar —
the contract's definitional postcondition is what was violated, on two
independent configurations.

This recommendation asserts nothing about the frontier-60 failures —
that evidence remains unavailable (#170). The #85 admission matrix is
updated in this PR now that the independent gate has passed.

## Evidence destinations and replay

- `out/experiments/frontier-6-rdpi/journal.jsonl` — append-only slot ledger.
- `out/experiments/frontier-6-rdpi/trials/<trial-id>/` — frozen submission
  bytes, `evidence-manifest.json`, grades, run records under
  `project/.yuurei/runs/`.
- `out/experiments/frontier-6-rdpi/export.json`, `report.json`,
  `report.md` — deterministic regeneration from plan + journal + evidence.
- Retrievable bundle: `~/coding-eval-evidence/frontier-6-rdpi/`
  (+ `.tar.gz` sibling) with `SHA256SUMS` and `BUNDLE-INFO.json`.
- Committed sanitized publish copies: `docs/reports/frontier-6-rdpi-report.md`,
  `docs/reports/frontier-6-rdpi.summary.json`, and the maintainer-authored
  `docs/reports/frontier-6-rdpi.findings.json` (per `docs/reporting.md`).
- Reproduce: `npm run experiment -- --config experiments/frontier-6-rdpi.config.json --check`
  verifies the frozen plan; `npm run report -- --config experiments/frontier-6-rdpi.config.json
  --findings docs/reports/frontier-6-rdpi.findings.json` rebuilds the report
  with its findings section; `npm run trial -- --collect <trial-dir>`
  regrades a frozen submission without relaunching.

## Historical integrity

No frontier-60 (or earlier) config, plan, journal, report, or grade was
modified. The admission matrix follows its dated convention — the
Decision header and this batch's postscript record the new 3/5 count as
a dated update, not a rewrite of any prior batch's record; earlier
counts remain in git history. This batch's slot ids, experiment name,
retention dir, and digests are distinct.
