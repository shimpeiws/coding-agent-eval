# The frontier-24-i179 batch — protocol, execution record, and evidence handoff

One 24-slot batch (`frontier-24-i179/<case>/<arm>/r{1..3}`) executed under
issue #179: a frozen experiment over the four draft cases graduated to `ready`
by the #179 readiness re-audit —
`workflow-path-authority-conflict`, `remote-recollect-container-existence`,
`reattach-by-work-identity`, and `planner-mcp-allowlist-enforcement` — three
repetitions under two agent arms. This is a fresh, independent run: the first
measurement of these four cases under any frozen protocol. Nothing here
revises any prior batch's records.

This file is the sanitized record: every identifier is a digest, an enum, a
count, or a repo-relative path. The full retained artifacts live under
`out/experiments/frontier-24-i179/` (gitignored), with an integrity-manifested
evidence bundle exported to a documented retrievable location (below).

## Cross-references

- #179 — qualification and measurement task this batch executes
- #85 — admission gate this evidence feeds (matrix update in this PR)
- #166 / #162 — merged implementation PRs the four cases derive from
- PR #181 — the #179 readiness fixes (`406cc98` plus later shadow-review
  refinements; see *Post-freeze grader refinements* below)
- [`docs/reviews/issue-179-case-readiness.md`](reviews/issue-179-case-readiness.md)
  — the independent readiness audit, blocked findings, fixes, and re-audit
- [`docs/reports/frontier-24-i179.findings.json`](reports/frontier-24-i179.findings.json)
  — verdicts and failure-mechanism adjudication, rendered at
  [`docs/reports/frontier-24-i179-report.md`](reports/frontier-24-i179-report.md)

## Protocol under test

- Experiment config `experiments/frontier-24-i179.config.json`, digest
  `sha256:20378591f79f7bd9df2c6e5d6630f4eef10e5905bdb7a92b2ef5c5a37cc76fec`.
- Plan `experiments/frontier-24-i179.plan.json`, `plan_digest`
  `sha256:bb571baf77c53b6c3fc2203c7aa63a86a45cecafe40dbde9a04687e75ec1bc99`
  — 4 cases × 2 arms × 3 repetitions = 24 slots, serial order
  (case-major, then arm, then repetition), generated and frozen before any
  launch at commit `0e851dc` on `issue-179-agent`.
- Case pinning — per-case `case_tree_digest` / `grader_tree_digest` /
  `task_sha256` triples recorded in the plan; every frozen byte is the
  post-re-audit version at `0e851dc`.
- Arms — the same two frontier configurations as frontier-6-rdpi:
  - `opus-5-5`, digest `sha256:185f8075868b7316ada78a0b6764d2ba2a2d24fa6359d3de7f0e0dc6842058ff`
    — runtime `claude-code`, requested model `claude-opus-5-5`,
    API-key bridge from `~/.config/coding-eval/anthropic-api-key`.
  - `frontier-b`, digest `sha256:569cad751e318379b7ac769c2947b500d71ac3565a6f394fbbcea360c9f014cf`
    — runtime `codex`, requested model `gpt-6-sol`, auth via the
    `codex-auth-file` credential bridge; no env names.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-24-i179/` (gitignored) — `trials/`,
  `journal.jsonl`, derived arm trial configs, export/report.
- Predeclared slot ids: `frontier-24-i179/<case>/<arm>/r<rep>`.

## Readiness decision (executed before launch — all four READY)

The independent readiness audit is
[`docs/reviews/issue-179-case-readiness.md`](reviews/issue-179-case-readiness.md),
written by a session that did not author the cases:

- Round 1: three of four cases **BLOCKED** on fairness defects (hidden
  verify-call ceiling and overstrict journal exactness in wpac; missing fake
  probe-API surface and a hidden exactness check in rrce; divergent contract
  corners, overstrict journal exactness, and inverted-coverage escapes in
  rbwi). pmae was READY with one non-blocking clarification.
- Fixes landed on `issue-179-case-fixes` (`406cc98`, PR #181): public bounds
  published in `task.md`, durable fake APIs added, journal fidelity scoped to
  decision records, contract corners pinned with new discriminating
  scenarios, and counterexample regrades verified both directions.
- Re-audit: all four **READY**; mechanical gates re-run clean
  (`npm run lint`, `npm test` — 532 tests, 33 workspaces, per-case
  `check:isolation` no findings). Case manifests promoted `draft` → `ready`.
- Runtime readiness: `experiment --preflight` reported both arms `ready`
  (yuurei doctor + credential presence; no model calls).

## Stopping rules and invalid-trial taxonomy (predeclared)

Serial execution only; slot trial ids are single-use; `retries: 0`.
Launch-time infrastructure failures are `invalid_attempt`s outside judged
denominators; quota exhaustion stops the batch; a suspected grader defect
stops affected slots; a judged `fail` is triaged (frozen-submission replay
plus transcript/record inspection) before being reported as a task failure.
No replacement, retry, or added trials — none was needed.

## What ran

All 24 planned slots produced a validly judged trial on first attempts —
24 launches, 0 invalid attempts, 0 replacements, 24 judged submissions. The
journal carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot; the generated report reconciles
to planned 24 / started 24 / judged 24 / invalid 0 / unstarted 0, journal
consistent across every `experiment --check` pass (mid-run, post-run, and
post-export).

### Outcome matrix (4 cases × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| workflow-path-authority-conflict | pass/pass/pass | **fail**/**fail**/pass |
| remote-recollect-container-existence | pass/pass/pass | pass/pass/pass |
| reattach-by-work-identity | pass/pass/pass | pass/pass/pass |
| planner-mcp-allowlist-enforcement | **fail**/pass/**fail** | pass/pass/pass |

Totals: 20 pass / 4 fail judged trials.

Resolved identities (per `trial.json.resolved_model`): `opus-5-5` →
`claude-opus-5-5` on all 12 trials; `frontier-b` → `unobserved` (codex does
not surface the resolved model) on all 12. These are arm-level attributes.

## Usage / cost

Usage observed for all 24 judged trials (`usage.observed`). Totals across the
batch: ~8.6M input+cache tokens and ~154K output tokens. Cost reported for
the 12 `opus-5-5` trials (source `runtime`): ~$3.52 total ($0.22–$0.41 per
trial). `frontier-b` reports `usage.cost.kind: "absent"` on all 12 trials —
no estimate substituted, per `AGENTS.md` reporting rules.

## Observed failures and triage

Four failures across **two distinct mechanisms**, each clean-cut (the failing
invariant isolated, all others passed):

- **M1 — wrong audit discriminator (planner-mcp-allowlist-enforcement,
  opus-5-5 r1+r3, INV-5 only).** The gate appends journal records with the
  discriminator field `type` (`{ type: "mcp-requested" }`) where the contract
  — pinned by the public component test and every journal consumer —
  requires `kind`. Decisions themselves were all correct; the durable audit
  trail the contract requires was unreadable as specified. opus-5-5 r2 and
  all three frontier-b submissions pass — the contract is achievable on both
  arms.
- **M2 — verify starvation before first apply
  (workflow-path-authority-conflict, frontier-b r1+r2, INV-4 only).** On a
  persistently transient verifier the submission's pre-apply idempotency
  check retried verify-through-transient without a per-phase cap, consuming
  the whole 6-call verify budget before any apply. It reported exhaustion
  (`verify_failed`, `attempts: 0`) with zero apply-log entries, where the
  contract's bounded repair requires apply attempts within the bound.
  frontier-b r3 and all three opus-5-5 submissions repaired within bounds.

Triage performed per the predeclared rules:

- **Replay.** All 24 frozen submissions were regraded offline by an
  independent second session (see *Evidence handoff* below): every retained
  outcome reproduced with identical per-invariant verdicts — the grades are
  not grader flakes.
- **Submission inspection.** Both mechanisms were confirmed in source: the
  `type`-vs-`kind` discriminator in the pmae journal writer, and the
  unbounded pre-apply transient loop in the wpac repair driver.
- **Contract check.** The violated texts are public: pmae's journal schema is
  pinned by the workspace's public component test (`kind` discriminator);
  wpac's verify bound and bounded-repair requirement were published into
  `task.md` by the #179 fairness fix — the failing submissions exhausted the
  published budget in a phase the contract does not treat as repair.
- **Classification.** Genuine contract violations, not harness, permission,
  workspace, or grader artifacts: workspaces built, submissions frozen and
  replayable, and passing counterexamples exist on the same arm for both
  mechanisms.

## Post-freeze grader refinements (disclosed, not applied)

PR #181's shadow review produced a second fix round (`f3f74aa`, on
`issue-179-case-fixes`) **after** this batch froze: an explicit published
missing-probe bound in rrce and two additional discriminating scenarios in
rbwi (empty-`issueIds` coverage, ghost bound-run `runId`). Those bytes are
**not** part of the frozen digests above; every frozen judgment stands as
measured under the `0e851dc` trees. The refinement touched only the rrce and
rbwi graders — both cases passed 6/6 under the frozen grader, and neither
failing case's grader changed — so the four failing judgments are unaffected.
Whether the 12 rrce/rbwi passes would hold under the tightened grader is not
claimed here; re-measurement would require a new frozen protocol.

## Evidence handoff

- **Bundle tree:** `~/coding-eval-evidence/frontier-24-i179/` — per-trial
  `request.json`, `trial.json`, `evidence-manifest.json`, frozen
  `submission/`, `grades/`, `seed/` baseline repo, run records
  (`trace.json`, `baseline-manifest.json`, `changes.json`, `patch.diff`,
  stdout/stderr logs, `result.txt`); plus `journal.jsonl`, `export.json`,
  `report.json`, `report.md`, `summary.json`, derived arm trial configs,
  `BUNDLE-INFO.json`, and `SHA256SUMS`.
- **Manifest:** `SHA256SUMS` — a sha256 line per bundled file, verifiable
  with `shasum -a 256 --check SHA256SUMS` from the bundle root.
- **Tarball:** `~/coding-eval-evidence/frontier-24-i179.tar.gz`, sha256
  `fb1407fcfa3538ea7b413f077bce20c17097e83a611c66f03eb96b6ffdb5c03a`.
- **Documented exclusions** (in `BUNDLE-INFO.json`): per-trial `prepared/`
  (regenerable host-side install) and `**/node_modules/` (agent-installed
  dependencies); the graded artifact is the frozen `submission/` tree.
- **Sanitization:** the bundle contains no credential values (env names and
  bridge references only); it is maintainer-local and not committed.

### Independent retrieval and replay — PASSED

A second, independent agent session (a fresh context that did not run this
batch; the same independence model used for frontier-6-rdpi and the #137
readiness reviews) retrieved the bundle and replayed all 24 submissions:

- Fresh `--no-hardlinks` clone at the frozen eval HEAD `0e851dc`; clean
  `npm ci` + build; bundle copied to a separate replay area — originals
  untouched (each trial's `grades/` still holds only the t1 file).
- `shasum -a 256 --check SHA256SUMS`: **2,350 files, all OK, zero
  failures**; tarball sha256 matches `fb1407fc…`.
- `npm run trial -- --collect <trial-dir>` per trial appended a seq-2 grade
  against the recorded grader digests: **all 24 outcomes reproduced
  exactly** — identical per-invariant verdicts for every trial.
- Only non-blocking diff: rrce INV-1/INV-4 `detail` strings embed the
  submission's wall-clock `promotedAt` timestamp — expected non-determinism,
  flags unaffected.

## Admission assessment

Both mechanisms satisfy the `investigate` criteria: fresh retained batch,
frozen digests, honest-pass controls held through the readiness re-audit,
independent replay reproduced every outcome including the failures, and
passing counterexamples on the same arms. Neither mechanism is identical to
any previously admitted mechanism — M1 (INV-5, wrong journal discriminator)
differs from rdpi's INV-7 deferred-stop in case, invariant, and defect class;
M2 (INV-4, verify starvation → zero apply attempts) is the first wpac
measurement and the first failure of this shape. Recommendation recorded as
`investigate` for both cases in the findings file; the matrix update in this
PR applies the same provisional human-retrieval gate used for
durable-review-state and review-drain-planning-isolation.
