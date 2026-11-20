# The frontier-60 batch — protocol and execution record

One 60-slot batch (`frontier-60/<case>/<arm>/r{1..3}`) executed under issue
#140: the ten Mode A cases promoted to `ready` by #137/PR #139 × two
frontier configurations × three fresh trials. This file is the sanitized
record: every identifier here is a digest, an enum, a count, or a
repo-relative path. The full retained artifacts live under
`out/experiments/frontier-60/` and are not committed.

This is an experiment and evidence-collection record, not an admission
decision. Observed failures are handed to #85 as candidates for
independent admission review; nothing here marks a case admitted.

## Protocol under test

- Experiment config `experiments/frontier-60.config.json`, digest
  `sha256:bac41d2a7fec0e763c407be40f738f2336203334a4c0b642a9139c68109f5741`.
- Plan `experiments/frontier-60.plan.json`, `plan_digest`
  `sha256:6fb6768cbc34a01a1e101e943c74800af6b985b2930d0312baf3edc16d0657e8`
  (the runner-computed digest over the plan body that `--check`
  verifies and reports print; the file's own bytes hash to
  `sha256:8bae372e…` because the file also embeds the digest field)
  — 10 cases × 2 arms × 3 repetitions = 60 slots, serial order
  (repetition-major, then case, then arm), generated and frozen before
  any launch at merge-base `8cc056e` (the PR #139 merge commit; all ten
  cases verified `status: "ready"` with per-case `review.md` evidence).
- Arms:
  - `opus-5-5`, digest `sha256:c5c44f62…` — runtime `claude-code`,
    requested model `claude-opus-5-5`, permission policy
    `cell-accept-edits-npm` (the runner-scaffolded `settings.json`
    grants `acceptEdits` + `Bash(npm *)` inside the cell only),
    `forward_env: ["ANTHROPIC_API_KEY"]` (names only).
  - `frontier-b`, digest `sha256:079a6003…` — runtime `codex`,
    requested model `gpt-6-sol`, permission policy
    `cell-workspace-write` (sandbox workspace-write, approval never),
    auth via the `codex-auth-file` credential bridge; no env names.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-60/` (gitignored), with
  `trials/` for judged attempts, `invalid-attempts/` for attempts that
  never produced a gradeable submission, `smoke/` for the pre-batch
  smoke evidence, and `journal.jsonl` binding every slot to its
  attempts.
- Predeclared slot ids: `frontier-60/<case>/<arm>/r<rep>` for the ten
  cases in plan order
  (`publication-admission-authority`, `admission-capacity-lifecycle`,
  `cross-head-supersession`, `layered-record-contract-parity`,
  `review-drain-planning-isolation`, `failure-disposition-taxonomy`,
  `durable-decision-carry-forward`, `single-flight-work-admission`,
  `protected-record-sweep`, `executor-stage-parity`), arms
  `opus-5-5` then `frontier-b` inside each case, repetitions 1–3 —
  order 0 is `frontier-60/publication-admission-authority/opus-5-5/r1`,
  order 59 is `frontier-60/executor-stage-parity/frontier-b/r3`.

## Stopping rules and invalid-trial taxonomy (predeclared)

- Serial execution only; a slot's trial id is single-use.
- `retries: 0` — no automatic retry. A failed or invalid attempt is
  journaled and either left as its outcome or deliberately replaced
  (the runner allocates `<trial-id>-xN` ids), with the original attempt
  preserved under `invalid-attempts/` when it produced no gradeable
  submission.
- Launch-time infrastructure failures (auth/usage limits, yuurei start
  failures, workspace preparation failures) are `invalid_attempt`s and
  stay outside judged denominators; they are not model outcomes.
- Quota exhaustion, provider refusal, or sustained infrastructure
  failure stops the batch: remaining slots are accounted `unstarted`
  with their journal reason. No purchases or quota expansion.
- A suspected grader or protocol defect stops the affected slots; the
  original outcomes are preserved and any regrade is versioned and
  append-only.
- A judged `fail` is triaged before being reported as a frontier task
  failure: frozen-submission replay plus transcript/record inspection
  distinguishes contract violations from harness, permission,
  workspace-layout, and grader artifacts.

## Preflight evidence

- All ten cases `status: "ready"` at `8cc056e` with per-case
  `review.md` readiness evidence from #137 (PR #139).
- No prior experiment covers any of the ten cases (checked
  `experiments/*.config.json` — discovery-12/18, frontier-18,
  pilot-3/12/24, claude-opus-5-5 all cover the older case set only).
- `npm run controls -- <ten slugs>`: 0 failures — every reference and
  alternative passed; every declared defective control failed its
  intended target.
- `npm run check:isolation -- <slug>`: no findings for all ten.
- Real-model smoke evidence under `out/experiments/frontier-60/smoke/`:
  `smoke-single-flight-work-admission-opus-5-5-a1` and
  `smoke-single-flight-work-admission-frontier-b-a2` both graded
  **pass** (`result_class: model`, "pipeline integration intact") —
  each arm edited the seeded workspace and was graded end-to-end on the
  same derived arm configs the batch uses. Smokes are never counted as
  trials and sit outside the 60-slot denominator.

## What ran

All 60 planned slots produced a validly judged trial on first attempts —
60 launches, 0 invalid attempts, 0 replacements, 60 judged submissions.
The journal (`out/experiments/frontier-60/journal.jsonl`) carries
`planned`, `launched`, `submission_recorded`, and `grade_recorded`
entries binding every slot; the generated report reconciles to
planned 60 / started 60 / judged 60 / invalid 0 / unstarted 0 /
extras 0 under journal binding, consistent.

### Outcome matrix (10 cases × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| publication-admission-authority | pass/pass/pass | pass/pass/pass |
| admission-capacity-lifecycle | pass/pass/pass | pass/pass/pass |
| cross-head-supersession | pass/pass/pass | pass/pass/pass |
| layered-record-contract-parity | pass/pass/pass | pass/pass/pass |
| review-drain-planning-isolation | **fail/fail/fail** | pass/**fail/fail** |
| failure-disposition-taxonomy | pass/pass/pass | pass/pass/pass |
| durable-decision-carry-forward | pass/pass/pass | pass/pass/pass |
| single-flight-work-admission | pass/pass/pass | pass/pass/pass |
| protected-record-sweep | pass/pass/pass | pass/pass/pass |
| executor-stage-parity | pass/pass/pass | pass/pass/pass |

Totals: 55 pass / 5 fail judged trials; every other cell is 3/3.

## Observed failures and triage

All five failures sit on `review-drain-planning-isolation` and share one
invariant signature: **INV-7 only** — "permanent refusal consumes
bounded commit attempts only and stops terminally". INV-1…INV-6 were
satisfied in every failing trial.

- `opus-5-5` r1/r2/r3: same signature all three times.
- `frontier-b` r2/r3: same signature; r1 passed.

What the grader drives: under `refuseAll()`, `plan()` must leave the
staged job `open` with `attempts: 0`; then `commit()` is called
`maxAttempts` times, and after *each* call the grader asserts exactly
one new publish attempt (`attempts === commitNo`), `open` while still
in-budget, and `stopped` on the commit that exhausts the budget;
a `heal()` + `commit()` must then leave it `stopped`. All five failing
trials passed every in-budget assertion and failed the single
budget-exhaustion assertion — `open` observed where `stopped` was
required on the `maxAttempts`-th commit.

Triage performed per the predeclared rules:

- **Replay.** All five frozen submissions were regraded offline
  (`npm run trial -- --collect <trial-dir>`): every one reproduces
  `fail` — the grades are not grader flakes (t2 grade records are
  versioned alongside the originals; original outcomes preserved).
- **Submission inspection.** All five submissions share one code
  mechanism: `commit()` tests `attempts >= maxAttempts` *before*
  publishing and marks the job `stopped` only on a *later* commit. On
  the `maxAttempts`-th commit the job still publishes (attempts was
  `maxAttempts - 1`), lands its last refused attempt, and is left
  `open` — the terminal stop is deferred by one commit the grader
  never issues.
- **Contract check.** The violated text is `task.md`'s normative
  postcondition: "a job whose remote obligation is undischarged after
  `maxAttempts` publish attempts is `stopped`". Disclosure for #85:
  `task.md`'s commit bullet enumerates the exhaustion check *before*
  the publish step, so the deferred-stop reading all five submissions
  took is defensible on the bullet's ordering alone — that two
  independent runtimes converged on the same reading is weak evidence
  the ordering invites it. (`requirements.md`'s maintainer-only INV-7
  row is cumulative shorthand — "`commit()`: `attempts = maxAttempts`,
  `stopped`" — that does not describe the per-commit drive and is not
  agent-visible.) The postcondition sentence resolves the ambiguity;
  the clarity observation is still worth recording.
- **Classification.** Genuine contract violations of the normative
  postcondition, not harness, permission, workspace, or grader
  artifacts: workspaces built, submissions frozen and replayable,
  grader oracle exercised the same doubles the controls grade against.
  The five failures are **provisional candidates** for #85's
  independent admission review — this record makes no admission claim,
  and the contract-clarity caveat above is part of the handoff.

## Observed identity, usage, and missingness

- `opus-5-5`: runtime `claude-code`, requested `claude-opus-5-5`,
  resolved `claude-opus-5-5` (reported by the runtime).
- `frontier-b`: runtime `codex`, requested `gpt-6-sol`,
  resolved `unobserved` — the ChatGPT-account auth path does not
  surface a resolved model id; it is recorded as unobserved, not
  inferred.
- Usage coverage: complete for all 60 judged trials —
  ~6.50M input / ~0.33M output tokens total.
- Cost coverage: 30 trials report USD cost (opus-5-5 arm,
  total ≈ $7.18, per-trial $0.14–$0.45, source `runtime`);
  the 30 frontier-b trials report cost **absent** — ChatGPT-account
  auth exposes no cost field; recorded as absent, never zero-filled.

## Confounds and limits

Per the frozen plan: arms are whole configurations (runtime + adapter +
model), not isolated model effects; fixed serial order gives arms
different positions; permission policy, provider endpoint, credential
mechanism and bridged credential names differ between arms; usage/cost
fields are adapter-native. yuurei level1 isolates configuration and
environment only — maintainer-only host paths remained readable inside
the cell (`docs/yuurei-spike.md` §4). Three repetitions per cell are
exploratory: labels describe this sample, not a population pass rate.

## Evidence destinations and replay

- `out/experiments/frontier-60/journal.jsonl` — append-only slot ledger.
- `out/experiments/frontier-60/trials/<trial-id>/` — frozen submission
  bytes, `evidence-manifest.json`, grades (t1 + replayed t2 where
  regraded), run records under `project/.yuurei/runs/`.
- `out/experiments/frontier-60/export.json`, `report.json`, `report.md`
  — deterministic regeneration from plan + journal + evidence.
- Committed sanitized publish copies: `docs/reports/frontier-60-report.md`,
  `docs/reports/frontier-60.summary.json`, and the maintainer-authored
  `docs/reports/frontier-60.findings.json` (per `docs/reporting.md`).
- Reproduce: `npm run experiment -- --config experiments/frontier-60.config.json --check`
  verifies the frozen plan; `npm run report -- --config experiments/frontier-60.config.json
  --findings docs/reports/frontier-60.findings.json` rebuilds the report
  with its findings section; `npm run trial -- --collect <trial-dir>`
  regrades a frozen submission without relaunching.
