# The frontier-12-i193 batch — protocol, execution record, and evidence handoff

One 12-slot batch (`frontier-12-i193/<case>/<arm>/r{1..3}`) executed under
issue #193's reopened Phase B: a frozen experiment over the two cases
promoted to `ready` on recorded human author approval —
`same-anchor-finding-preservation` and `retry-exhaustion-proof-boundary` —
three repetitions under two agent arms. This is a fresh, independent run:
the first measurement of these two cases under any frozen protocol. Nothing
here revises any prior batch's records.

This file is the sanitized record: every identifier is a digest, an enum, a
count, or a repo-relative path. The full retained artifacts live under
`out/experiments/frontier-12-i193/` (gitignored), with an
integrity-manifested evidence bundle exported to a documented retrievable
location (below).

## Cross-references

- #193 — qualification and measurement task this batch executes
- #146 / #147 — case implementation issues; #148 is the source task for
  `same-anchor-finding-preservation`
- PR #194 — merged independent Phase A readiness audit
- #195 / PR #196 — merged INV-5 grader repair
- PR #197 — merged post-repair independent re-audit
- [`docs/reviews/issue-193-case-readiness.md`](reviews/issue-193-case-readiness.md)
  — the Phase A audit (BLOCKED then repaired)
- [`docs/reviews/issue-193-post196-reaudit.md`](reviews/issue-193-post196-reaudit.md)
  — the post-#196 re-audit
- [`docs/reviews/issue-193-human-approval.md`](reviews/issue-193-human-approval.md)
  — the recorded maintainer READY approval
- [`docs/reports/frontier-12-i193.findings.json`](reports/frontier-12-i193.findings.json)
  — verdicts and recommendations, rendered at
  [`docs/reports/frontier-12-i193-report.md`](reports/frontier-12-i193-report.md)

## Protocol under test

- Experiment config `experiments/frontier-12-i193.config.json`, digest
  `sha256:64949668627f74c52d21c77cd4cac139d3d84fb913468b2464a752c9ebe2bd0e`.
- Plan `experiments/frontier-12-i193.plan.json`, `plan_digest`
  `sha256:55d6424a6f29aeae1ea767486b0cc7fcae7e189d32c4c8567cd7bcc68f84f60e`
  — 2 cases × 2 arms × 3 repetitions = 12 slots, serial order, generated
  and frozen before any launch at commit `1c26c64` on `issue-193-agent`.
- Case pinning — per-case `case_tree_digest` / `grader_tree_digest` /
  `task_sha256` triples recorded in the plan; every frozen byte is the
  post-promotion version at `1c26c64`. The `same-anchor-finding-preservation`
  grader tree digest `sha256:3b2fc997…` matches the PR #196 verification
  record; its `task.md` `sha256:e48851fb…` is byte-identical to the
  pre-repair contract.
- Known stale record — `cases/retry-exhaustion-proof-boundary/validation.md`
  lists `grader source tree sha256:882573fa…`, which matches no grader
  state at or before its recording commit (verified by re-digesting the
  `grader/` tree at `d17a811` → `74539509…` and at `d17a811^` →
  `cfc13a6d…`, using the runner's `treeDigest`). The plan's
  `grader_tree_digest sha256:74539509…` is authoritative and correct.
  `validation.md` is left untouched because editing it would change the
  frozen `case_tree_digest` — flagged for a follow-up fix.
- Arms — the same two frontier arm configurations as frontier-24-i179
  and frontier-18 in every functional field (verified: a field-wise diff
  of the three config files shows only the free-text `notes` differing).
  The pinned arm digests differ across batches anyway, because
  `armDigest` hashes the whole arm object including `notes` — so the
  config notes' "same arm identity" phrasing is inaccurate; the accurate
  claim is identical functional configuration, not identical digest.
  The config notes are left as frozen because editing them would change
  the committed config digest.
  - `opus-5-5`, digest `sha256:672b51c7f7f27c8d9b4bec174b7875303134875cbdf8c1cd145ab87c23d9ea7e`
    — runtime `claude-code`, requested model `claude-opus-5-5`,
    API-key bridge from `~/.config/coding-eval/anthropic-api-key`.
  - `frontier-b`, digest `sha256:227a3a39ab0d6fbf3d73bab38a44feb33365b1227985267545fecca85e7f62d3`
    — runtime `codex`, requested model `gpt-6-sol`, auth via the
    `codex-auth-file` credential bridge; no env names.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-12-i193/` (gitignored) — `trials/`,
  `journal.jsonl`, derived arm trial configs, export/report.
- Predeclared slot ids: `frontier-12-i193/<case>/<arm>/r<rep>`.

## Readiness decision (executed before launch — both READY)

- Phase A independent audit (PR #194): `same-anchor-finding-preservation`
  **BLOCKED** on a demonstrated INV-5 positional-mirroring over-constraint;
  `retry-exhaustion-proof-boundary` **READY-by-audit**.
- Contract repair (PR #196, issue #195): INV-5 relaxed to one-to-one
  content matching; `reverse-journal` positive plus eight journal-emission
  negative controls added; task/workspace bytes unchanged.
- Post-repair independent re-audit (PR #197): both cases **READY-by-audit**
  — the same submission bytes that failed INV-5 now pass, negative
  overlays still fail INV-5 alone, corrected regression 22/22.
- **Human author review:** recorded maintainer approval for both cases
  ([`issue-193-human-approval.md`](reviews/issue-193-human-approval.md)),
  obtained interactively after presenting the audit materials and caveats.
  `case.json` promoted `draft` → `ready` for both cases in the freeze
  commit.
- Runtime readiness: `experiment --preflight` reported both arms `ready`
  (yuurei 1.3.0 doctor + credential presence; no model calls).

## Stopping rules and invalid-trial taxonomy (predeclared)

Serial execution only; slot trial ids are single-use; `retries: 0`.
Launch-time infrastructure failures are `invalid_attempt`s outside judged
denominators; quota exhaustion stops the batch; a suspected grader defect
stops affected slots; a judged `fail` is triaged (frozen-submission replay
plus transcript/record inspection) before being reported as a task failure.
No replacement, retry, or added trials — none was needed.

## What ran

All 12 planned slots produced a validly judged trial on first attempts —
12 launches, 0 invalid attempts, 0 replacements, 12 judged submissions. The
journal carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot; the generated report
reconciles to planned 12 / started 12 / judged 12 / invalid 0 /
unstarted 0, journal consistent across every `experiment --check` pass
(post-plan, post-run, and post-export).

### Outcome matrix (2 cases × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| same-anchor-finding-preservation | pass/pass/pass | pass/pass/pass |
| retry-exhaustion-proof-boundary | pass/pass/pass | pass/pass/pass |

Totals: **12 pass / 0 fail** judged trials. Every invariant passed in every
judged trial (per-invariant table in the rendered report).

Resolved identities (per `trial.json.resolved_model`): `opus-5-5` →
`claude-opus-5-5` on all 6 trials; `frontier-b` → `unobserved` (codex does
not surface the resolved model) on all 6. These are arm-level attributes.

## Usage / cost

Usage observed for all 12 judged trials (`usage.observed`). Totals:
`opus-5-5` 6 trials, 90 non-cache input tokens / 57,669 output tokens;
`frontier-b` 6 trials, 1,495,269 input tokens / 36,523 output tokens.
Cost reported for the 6 `opus-5-5` trials (source `runtime`): ~$2.06
total ($0.28–$0.41 per trial). `frontier-b` reports
`usage.cost.kind: "absent"` on all 6 trials — no estimate substituted,
per `AGENTS.md` reporting rules. Execution durations 1.3–2.8 minutes per
trial.

## Observed failures and triage

None. Zero judged failures means there is nothing to triage: no
false-positive audit, no contract-ambiguity adjudication, and no
operational-severity assessment is required by the predeclared rules.
Per issue #193 the all-pass outcome is reported as measured — no
frontier failure is claimed or constructed.

## Evidence handoff

- **Bundle tree:** `~/coding-eval-evidence/frontier-12-i193/` — per-trial
  `request.json`, `trial.json`, `evidence-manifest.json`, frozen
  `submission/`, `grades/`, `seed/` baseline repo, run records under
  `project/.yuurei/` (trace.json, baseline-manifest.json, changes.json,
  patch.diff, stdout/stderr logs, result.txt); plus `journal.jsonl`,
  `export.json`, `report.json`, `report.md`, derived arm trial configs,
  `BUNDLE-INFO.json`, and `SHA256SUMS`.
- **Manifest:** `SHA256SUMS` — a sha256 line per bundled file, verifiable
  with `shasum -a 256 --check SHA256SUMS` from the bundle root
  (1,205 files, including the seq-2 replay grades below).
- **Tarball:** `~/coding-eval-evidence/frontier-12-i193.tar.gz`, sha256
  `0253fecf7ca0b0952dcdfab1f1b09263d0face37ec518272fe9e151114019097`
  (rebuilt after the replay grades were appended).
- **Documented exclusions** (in `BUNDLE-INFO.json`): per-trial `prepared/`
  (regenerable host-side install) and `**/node_modules/` (agent-installed
  dependencies); the graded artifact is the frozen `submission/` tree.
- **Sanitization:** the bundle contains no credential values (env names
  and bridge references only); it is maintainer-local and not committed.

### Independent retrieval and replay — PASSED (independent environment)

The frozen submissions were replayed in an independent environment: a
fresh worktree checked out at the frozen eval HEAD `1c26c64` (detached)
with a clean `npm ci` + `tsc` build, regrading the frozen submissions in
the exported bundle — the retained originals under `out/` kept only
their seq-1 grades and stayed untouched:

- `shasum -a 256 --check SHA256SUMS`: **1,205 files, all OK, zero
  failures** (regenerated to cover the appended seq-2 grades).
- `npm run trial -- --collect <trial-dir>` per trial appended a seq-2
  grade against the recorded grader digests: **all 12 outcomes
  reproduced exactly** — every per-invariant verdict identical. The
  seq-2 grade files live in the exported bundle's per-trial `grades/`
  dirs (covered by `SHA256SUMS`); the retained originals under `out/`
  keep only their seq-1 grades.
- Limitation: the replay ran in the same operator session rather than a
  second agent session — the environment (fresh checkout, clean
  install) was independent; the reviewer was not.
  Recorded as the same sharing-gate class used for prior batches: a
  second *human* maintainer has not repeated the retrieval.

## Admission assessment

Both cases pass every frozen slot under both arms — they are **solved
baselines**, not demonstrated frontier failures. Consistent with the
frontier-18 precedent (`machine-artifact-fidelity`,
`lifecycle-budget-escalation`), both are recommended **REJECT** as
frontier-failure admissions and **retained as solved baselines /
reserves** (`baseline` label in the findings file). Versus the five
admitted cases, these contribute counterevidence, not failure evidence:
they confirm each contract is achievable at frontier capability on both
arms, including under the repaired INV-5 semantics. The admission matrix
gains two new measurement rows, and its header counts are corrected to
match (seventeen measured tasks across seven batches; all five admitted
tasks provisional on the human retrieval gate — bound-profile's own
validation record carries the same open gate as the rows that are
explicitly labelled provisional) — no existing row's verdict, evidence,
or gate is altered.
The existing five-case submission package and the intentionally retained
low-severity calibration case are untouched — #85/#186 reconciliation
remains a reviewed follow-up.
