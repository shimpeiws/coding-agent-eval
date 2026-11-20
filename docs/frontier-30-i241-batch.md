# The frontier-30-i241 batch — protocol, execution record, and evidence handoff

One 30-slot batch (`frontier-30-i241/<case>/<arm>/r{1..3}`) executed under
issue #241's Stage 4: a frozen experiment over the five Mode A cases
promoted to `ready` by the #241 readiness gate —
`diff-header-attribution-boundary`, `durable-profile-recovery-consumption`,
`updater-membership-rollback`, `approved-issue-patch-resume`, and
`local-certified-repair-retry` — three repetitions under two agent arms.
This is a fresh, independent run: the first measurement of these five
cases under any frozen protocol. Nothing here revises any prior batch's
records.

This file is the sanitized record: every identifier is a digest, an
enum, a count, or a repo-relative path. The full retained artifacts
live under `out/experiments/frontier-30-i241/` (gitignored).

## Cross-references

- #241 — the stage-gated task this batch executes
- #230–#234 — case implementation issues; PRs #235/#237/#238/#239/#240
  merged the implementations
- PR #243 — merged the independent Stage 2 audit fixes and per-case
  `review.md` records
- PR #244 — merged readiness gate record + `ready` promotions
  (`7a6c90d`)
- [`docs/reviews/issue-241-readiness-gate.md`](reviews/issue-241-readiness-gate.md)
  — the Stage 3 gate record with per-case decisions, executed
  evidence, and the recorded human approval
- [`docs/reports/frontier-30-i241.findings.json`](reports/frontier-30-i241.findings.json)
  — verdicts and recommendations, rendered at
  [`docs/reports/frontier-30-i241-report.md`](reports/frontier-30-i241-report.md)
  (machine-readable twin:
  [`frontier-30-i241.summary.json`](reports/frontier-30-i241.summary.json))

## Protocol under test

- Experiment config `experiments/frontier-30-i241.config.json`, digest
  `sha256:41155d6aca922fca709c5525dfb5a866e3b1d5dba01c9d6d1edd63eb4415d903`.
- Plan `experiments/frontier-30-i241.plan.json`, `plan_digest`
  `sha256:1221cd0a3678e4e90277cae8da80a7d9809ea2aa92742c388835496045d1fc02`
  — 5 cases × 2 arms × 3 repetitions = 30 slots, serial order,
  generated and frozen before any launch on `issue-241-agent` at the
  post-promotion tree (merge `7a6c90d`).
- Case pinning — per-case `case_tree_digest` / `grader_tree_digest` /
  `task_sha256` triples recorded in the plan; every frozen byte is the
  post-promotion version at the merge of PR #244.
- Arms — the same two frontier arm configurations as frontier-24-i222,
  frontier-12-i193, frontier-24-i179 and frontier-18 in every
  functional field (only the free-text `notes` differ; arm digests
  hash `notes` too, so the accurate claim is identical functional
  configuration, not identical digest).
  - `opus-5-5`, digest
    `sha256:a639049387c15fbc41ad72db976090b0aa8affc23d17505b0da9c8ed256bb5c7`
    — runtime `claude-code`, requested model `claude-opus-5-5`,
    API-key bridge from `~/.config/coding-eval/anthropic-api-key`.
    Resolved model observed `claude-opus-5-5` on every judged slot.
  - `frontier-b`, digest
    `sha256:0d5b1c27b676a3cb5d7590d6ab068cab8bf946388ec05c36d93984638ac193bd`
    — runtime `codex`, requested model `gpt-6-sol`, auth via the
    `codex-auth-file` credential bridge; no env names. Resolved model
    unobserved on every judged slot — recorded `unknown`, not inferred.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-30-i241/` (gitignored) —
  `trials/`, `journal.jsonl`, derived arm trial configs, export/report.
- Predeclared slot ids: `frontier-30-i241/<case>/<arm>/r<rep>`.

## Readiness decision (executed before launch — all five READY)

- Stage 2 independent audit: all five cases returned
  `CHANGES_REQUIRED` with demonstrated findings; every finding was
  fixed and re-verified on the PR #243 tree (12/12 regression subtests
  per case, lint/isolation/submission gates clean).
- Stage 3 gate (`docs/reviews/issue-241-readiness-gate.md`, PR #244):
  per-case ready decisions recorded; explicit human approval of all
  five cases and this 30-slot plan on 2026-11-04.
- Preflight (2026-11-04): `valid` — pinned yuurei 1.3.0, all five case
  manifests/isolation/dependency checks ok, ambient npm cache
  resolvable, retention writable with ~23.8 GB free (≥2 GiB required),
  `opus-5-5` ready via API-key env bridge, `frontier-b` ready via the
  codex auth-file bridge. No credential values were read or recorded.
- One detector-level fix shipped inside the gate PR
  (`control-health.ts` word-bounding of the `syntaxerror`
  harness-failure pattern): the `ready` promotions activated the
  strict control gate for the first time and it misclassified
  `defective-partial-write`'s judged INV-5 failure as a build crash
  (domain exception `PatchSyntaxError`). Fix verified by a full 45-run
  control pass across the five cases (9 declared controls each).

## Execution record

- 30/30 slots launched serially, 30/30 judged, 0 invalid attempts,
  0 unstarted slots, 0 timed-out submissions. Journal reconciles
  cleanly (started + unstarted = planned; judged + invalid = bound
  attempts).
- Wall-clock per slot ranged ~52 s–3.0 min; totals and per-cell usage
  are in the report's usage table (Codex input tokens ~0.5–1.1 M per
  case×3, Opus output ~18–31 k per case×3; cost reported×3 for the
  Anthropic arm, absent×3 for the auth-file arm).

## Results

| case | opus-5-5 | frontier-b |
| --- | --- | --- |
| diff-header-attribution-boundary | 3/3 pass | 3/3 pass |
| durable-profile-recovery-consumption | 1/3 pass | 0/3 pass |
| updater-membership-rollback | 3/3 pass | 3/3 pass |
| approved-issue-patch-resume | 3/3 pass | 3/3 pass |
| local-certified-repair-retry | 3/3 pass | 3/3 pass |

Totals: 25/30 pass, 5/30 fail — every failure is
`durable-profile-recovery-consumption` INV-2 with the identical
signature (`failed run: error=launch of w1 failed outcome=[]
intent="pending"`).

## The five INV-2 failures — what the submissions actually did

All five failing submissions (opus-5-5 r2/r3; frontier-b r1/r2/r3)
gate their `spawn` catch on `error instanceof LaunchError` and
rethrow anything else. The grader's fake launcher is implemented in
the grader package — it cannot import the workspace's `LaunchError`
class, so it throws a plain `Error` carrying `name = "LaunchError"`.
`instanceof` never matches across that boundary, the raw error
propagates, `dispatch` exits without a report (`outcome=[]`), and
INV-2 fails. The single pass in the cell (opus-5-5 r1) uses an
unconditional `catch`, matching the reference and the literal task
wording: "On a thrown error the outcome is `launch-failed`."

Two readings are both defensible:

- **Grader's reading (literal):** any thrown spawn error must produce
  the `launch-failed` outcome; the port-propagation clause covers
  errors from the *other* ports (ledger, capacity, snapshot). The
  reference and alternative controls implement exactly this.
- **The models' reading (typed):** `LaunchError` → `launch-failed`,
  any other error propagates — which is also the more conservative
  engineering choice given "Exceptions thrown by a port propagate;
  `dispatch` must not swallow them."

Notably the core measured semantics did not fail: in every failing
submission the intent remains `pending`, nothing is consumed on a
failed launch, and consumption is gated on a successful spawn — the
behavioral heart of INV-2. What failed is the report production on a
boundary the two contract clauses read differently on.

Per issue #241 these five fails are recorded as `investigate`
candidate failures in the findings file, **not** as approved frontier
failures, pending human adjudication of the contract-wording tension
("a thrown error" vs "exceptions thrown by a port propagate") and of
whether the duck-typed grader error is a fair fixture or should be
replaced by a real `LaunchError` subclass delivered through the
workspace's own launcher type.

## Evidence handoff

- Journal: `out/experiments/frontier-30-i241/journal.jsonl` (1
  planned + 30 launched + 30 submission_recorded + 30 grade_recorded;
  append-only, seq 1..91).
- Per-trial retained dirs: `out/experiments/frontier-30-i241/trials/<trial-id>/`
  with `evidence-manifest.json`, frozen `submission/`, `grades/`,
  `request.json`, `trial.json`, `seed/`, `project/`.
- Export: `out/experiments/frontier-30-i241/export.json`;
  sanitized report regenerated deterministically into
  `docs/reports/frontier-30-i241-report.md` +
  `frontier-30-i241.summary.json`.
- Reproduction: `npm run trial -- --collect <trial-dir>` regrades any
  frozen submission offline without a model call.
- No credentials, host paths, or private artifacts appear in committed
  records; trial ids map to opaque labels via `trialLabel(...)`.

## Limits

- Three repetitions are exploratory — labels describe this sample,
  not a stable population pass rate.
- Arms are whole configurations; `plan.confounds` lists the recorded
  inter-arm differences (runtime, provider, permission policy,
  credential mechanism, serial position).
- yuurei `level1` isolates configuration/environment only; same-user
  host paths remained readable inside the cell — results support no
  containment claims.
