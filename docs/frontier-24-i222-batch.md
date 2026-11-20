# The frontier-24-i222 batch — protocol, execution record, and evidence handoff

One 24-slot batch (`frontier-24-i222/<case>/<arm>/r{1..3}`) executed under
issue #222's Phase 2: a frozen experiment over the four Mode A cases
promoted to `ready` by the #222 readiness gate —
`lane-ownership-containment`, `reviewer-signal-provenance`,
`shared-bus-attribution-supervision`, and `finding-disposition-evidence` —
three repetitions under two agent arms. This is a fresh, independent run:
the first measurement of these four cases under any frozen protocol.
Nothing here revises any prior batch's records.

This file is the sanitized record: every identifier is a digest, an enum, a
count, or a repo-relative path. The full retained artifacts live under
`out/experiments/frontier-24-i222/` (gitignored), with an
integrity-manifested evidence bundle exported to a documented retrievable
location (below).

## Cross-references

- #222 — qualification and measurement task this batch executes
- #206–#209 — case implementation issues; PRs #211/#213/#214/#215 merged
  the implementations
- #216 / PR #217 — merged independent Mode A case audit
- #218 / PR #220 — merged F-1/F-2 blocking repair for
  `shared-bus-attribution-supervision`
- PR #223 — merged readiness gate record + `ready` promotions
- [`docs/reviews/issue-216-mode-a-case-audit.md`](reviews/issue-216-mode-a-case-audit.md)
  — the independent audit
- [`docs/reviews/issue-222-readiness-gate.md`](reviews/issue-222-readiness-gate.md)
  — the Phase 1 gate record with per-case decisions and executed evidence
- [`docs/reports/frontier-24-i222.findings.json`](reports/frontier-24-i222.findings.json)
  — verdicts and recommendations, rendered at
  [`docs/reports/frontier-24-i222-report.md`](reports/frontier-24-i222-report.md)

## Protocol under test

- Experiment config `experiments/frontier-24-i222.config.json`, digest
  `sha256:322809557a4e6fdf632fc57b52e10fb24e306dc9301045b61156e799831e45c2`.
- Plan `experiments/frontier-24-i222.plan.json`, `plan_digest`
  `sha256:21a2b0bd0c7f28af2acba603e17b64b117b33065a14c34f9e8f44e5782f6e734`
  — 4 cases × 2 arms × 3 repetitions = 24 slots, serial order, generated
  and frozen before any launch at commit `7588083` on `issue-222-trials`.
- Case pinning — per-case `case_tree_digest` / `grader_tree_digest` /
  `task_sha256` triples recorded in the plan; every frozen byte is the
  post-promotion version at the merge of PR #223 (`bcdd5ca`).
- Case order follows the issue's prescribed run order:
  `lane-ownership-containment`, `reviewer-signal-provenance`,
  `shared-bus-attribution-supervision`, `finding-disposition-evidence`.
- Arms — the same two frontier arm configurations as frontier-12-i193,
  frontier-24-i179 and frontier-18 in every functional field (verified:
  a field-wise diff shows only the free-text `notes` differing). The
  pinned arm digests differ across batches anyway, because `armDigest`
  hashes the whole arm object including `notes` — the accurate claim is
  identical functional configuration, not identical digest.
  - `opus-5-5`, digest
    `sha256:397e458b3dbad492d6d15af40ce0cf2217a0aace1a7aaf287d625d1252e1f122`
    — runtime `claude-code`, requested model `claude-opus-5-5`,
    API-key bridge from `~/.config/coding-eval/anthropic-api-key`.
  - `frontier-b`, digest
    `sha256:70754568671dfcad7807aa91c7a62400fff9109587e0ceab6a287a1abe25437c`
    — runtime `codex`, requested model `gpt-6-sol`, auth via the
    `codex-auth-file` credential bridge; no env names.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-24-i222/` (gitignored) —
  `trials/`, `journal.jsonl`, derived arm trial configs, export/report.
- Predeclared slot ids: `frontier-24-i222/<case>/<arm>/r<rep>`.

## Readiness decision (executed before launch — all four READY)

- Independent audit (#216/PR #217): `finding-disposition-evidence`,
  `reviewer-signal-provenance`, `lane-ownership-containment` **ready**;
  `shared-bus-attribution-supervision` **fix-required** on blocking
  findings F-1/F-2.
- Blocking repair (#218/PR #220): `task.md` clause 3 made attributed-event
  recording mandatory to match the `evidenceEvents` assertions;
  `["create","subscribe"]` added to all three INV-1 order observations;
  `defective-subscribe-before-create` negative control added failing
  exactly `INV-1`.
- Readiness gate (#222 Phase 1, PR #223): independent recheck on the
  post-#220 tree — F-1 closed by inspection plus executed
  conforming-control witness, F-2 closed by the executed negative
  control; all four cases promoted `draft` → `ready`. Recorded in
  `docs/reviews/issue-222-readiness-gate.md`.
- Runtime readiness: `experiment --preflight` reported both arms `ready`
  (yuurei 1.3.0 doctor + credential presence; no model calls). The
  Anthropic arm required `ANTHROPIC_API_KEY` exported from
  `~/.config/coding-eval/anthropic-api-key`.

## Stopping rules and invalid-trial taxonomy (predeclared)

Serial execution only; slot trial ids are single-use; `retries: 0`.
Launch-time infrastructure failures are `invalid_attempt`s outside judged
denominators; quota exhaustion stops the batch; a suspected grader defect
stops affected slots; a judged `fail` is triaged (frozen-submission replay
plus transcript/record inspection) before being reported as a task
failure. No replacement, retry, or added trials — none was needed.

## What ran

All 24 planned slots produced a validly judged trial on first attempts —
24 launches, 0 invalid attempts, 0 replacements, 24 judged submissions.
The journal carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot; the generated report
reconciles to planned 24 / started 24 / judged 24 / invalid 0 /
unstarted 0, journal consistent across every `experiment --check` pass.

### Outcome matrix (4 cases × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| lane-ownership-containment | pass/pass/pass | pass/pass/pass |
| reviewer-signal-provenance | pass/pass/pass | pass/pass/pass |
| shared-bus-attribution-supervision | pass/pass/pass | pass/pass/pass |
| finding-disposition-evidence | pass/pass/pass | pass/pass/pass |

Totals: **24 pass / 0 fail** judged trials. Every invariant passed in
every judged trial (per-invariant table in the rendered report).

Resolved identities (per `trial.json.realized.model`): `opus-5-5` →
`claude-opus-5-5` on all 12 trials; `frontier-b` → unobserved (codex does
not surface the resolved model) on all 12. These are arm-level
attributes.

## Usage / cost

Usage observed for all 24 judged trials (`usage.observed`). Totals:
`opus-5-5` 12 trials, ~4.01M input tokens including cache traffic
(4,008,873 = 26 direct + cache write/read) / 190,899 output tokens;
`frontier-b` 12 trials, 4,876,891 input tokens / 109,076 output tokens.
Cost reported for the 12 `opus-5-5` trials (source `runtime`): ~$6.56
total ($0.33–$0.94 per trial). `frontier-b` reports cost `absent` on all
12 trials — no estimate substituted, per `AGENTS.md` reporting rules.
Execution durations ~1.5–4.5 minutes per trial.

## Observed failures and triage

None. Zero judged failures means there is nothing to triage: no
false-positive audit, no contract-ambiguity adjudication, and no
operational-severity assessment is required by the predeclared rules.
Per issue #222 the all-pass outcome is reported as measured — no
frontier failure is claimed or constructed.

## Evidence handoff

- **Bundle tree:** `~/coding-eval-evidence/frontier-24-i222/` — per-trial
  `request.json`, `trial.json`, `evidence-manifest.json`, frozen
  `submission/`, `grades/` (seq-1 and seq-2), `seed/` baseline repo, run
  records under `project/.yuurei/` (trace.json, baseline-manifest.json,
  changes.json, patch.diff, stdout/stderr logs, result.txt); plus
  `journal.jsonl`, `export.json`, `report.json`, `report.md`, derived
  arm trial configs, `BUNDLE-INFO.json`, and `SHA256SUMS`.
- **Manifest:** `SHA256SUMS` — a sha256 line per bundled file, verifiable
  with `shasum -a 256 --check SHA256SUMS` from the bundle root
  (2,407 files, including the seq-2 replay grades below).
- **Tarball:** `~/coding-eval-evidence/frontier-24-i222.tar.gz`, sha256
  `eac32afb30404a4f77cb33ab6256844e396dd1e8961c1063cb6b48cd13c99880`.
- **Documented exclusions** (in `BUNDLE-INFO.json`): per-trial `prepared/`
  (regenerable host-side install) and `**/node_modules/` (agent-installed
  dependencies); the graded artifact is the frozen `submission/` tree.
- **Sanitization:** the bundle contains no credential values (env names
  and bridge references only); it is maintainer-local and not committed.

### Independent retrieval and replay — PASSED (independent environment)

The frozen submissions were replayed in an independent environment: a
fresh worktree checked out at `14f2328` (detached) with a clean
`npm ci` + `tsc` build, regrading every frozen submission in the
exported bundle via `npm run trial -- --collect <trial-dir>`:

- `shasum -a 256 --check SHA256SUMS`: **2,407 files** covered, including
  the appended seq-2 grades (manifest generated after the replay).
- Seq-2 grades appended per trial against the recorded grader digests:
  **all 24 outcomes reproduced exactly** — `pass` for every trial, and a
  per-invariant comparison of seq-1 vs seq-2 grade files shows **zero
  mismatches** across all 144 invariant verdicts.
- The seq-2 grade files live in the exported bundle's per-trial
  `grades/` dirs (covered by `SHA256SUMS`); the retained originals under
  `out/` keep only their seq-1 grades.
- Limitation: the replay ran in the same operator session rather than a
  second agent session — the environment (fresh checkout, clean
  install) was independent; the reviewer was not. Recorded as the same
  sharing-gate class used for prior batches: a second *human* maintainer
  has not repeated the retrieval.

## Admission assessment

All four cases pass every frozen slot under both arms — they are
**solved baselines**, not demonstrated frontier failures. Consistent
with the frontier-18 and frontier-12-i193 precedents, all four are
recommended **REJECT** as frontier-failure admissions and **retained as
solved baselines / regression controls**: they verify the harness and
contract machinery end to end, but issue #222's goal of *measured,
independently reproducible model failures* is not met by any of them,
so none is recommended for addition to the hackathon submission
package. The existing five-case submission set stays unchanged.

Ranking by confirmed frontier-failure strength: no case demonstrated a
failure, so the ranking is empty — the ordering below reflects only the
audit-prior on contract novelty (not an observed-result claim):

1. `lane-ownership-containment` — largest contract surface; still solved.
2. `reviewer-signal-provenance` — deep lifecycle contract; still solved.
3. `shared-bus-attribution-supervision` — post-repair attribution
   contract; still solved.
4. `finding-disposition-evidence` — nearest neighbor to existing
   finding-ledger cases; still solved.

## Follow-ups

- No new grader-fairness or execution blockers were discovered — no
  follow-up issues required by the issue's deliverables.
- The nonblocking coverage gaps F-3–F-9 and the `diagnostic`-evidence
  ambiguity stay tracked under #219 (unchanged scope).
- Candidate standing improvement (from the #223 review): an automated
  `task.md`↔grader wording-consistency guard would catch F-1-class
  divergences before audit; not filed, offered as context for #219 or a
  later tooling issue.
