# The frontier-6-i253 batch — protocol, execution record, and evidence handoff

One six-slot batch (`frontier-6-i253/shared-bus-attribution-supervision/<arm>/r{1..3}`)
executed under issue #253: six fresh model trials for
`shared-bus-attribution-supervision` under the clarified post-#248 contract —
three repetitions under each of the two frontier arm configurations from
`frontier-24-i222`. This is a fresh, independent run answering the question the
post-#248 regrade left open: whether the clarified contract produces a measured
frontier failure or remains a solved baseline. Nothing here revises the
original batch's, the regrade's, or any other batch's records.

This file is the sanitized record: every identifier is a digest, an enum, a
count, or a repo-relative path — plus the tilde-form evidence root
`~/coding-eval-evidence/` (the documented evidence-handoff convention, not a
host path). The full retained artifacts live under
`out/experiments/frontier-6-i253/` (gitignored), with an integrity-manifested
evidence bundle exported to the location recorded below.

## Cross-references

- #253 — this task; #248 — the audit-gap remediation whose clarified contract
  is under test; #250 / PR #251 — the post-#248 regrade this batch follows up;
  #222 — the original frozen batch; #216 / PR #217 — the independent Mode A
  audit; #218 / PR #220 — the F-1/F-2 blocking repair; PR #223 — the readiness
  gate.
- [`docs/frontier-24-i222-post248-regrade.md`](frontier-24-i222-post248-regrade.md)
  — the regrade whose shared-bus recommendation this batch executes.
- [`docs/frontier-24-i222-batch.md`](frontier-24-i222-batch.md) — the original
  batch record and evidence handoff.
- [`docs/reports/frontier-6-i253.findings.json`](reports/frontier-6-i253.findings.json)
  — maintainer-authored verdicts and the case recommendation; rendered at
  [`docs/reports/frontier-6-i253-report.md`](reports/frontier-6-i253-report.md)
  with [`docs/reports/frontier-6-i253.summary.json`](reports/frontier-6-i253.summary.json).

## Protocol under test

- Experiment config `experiments/frontier-6-i253.config.json`, digest
  `sha256:2d465571dfeb849a6860de36b1b6a8cc937a1cd1a84583556b41c1789aea9199`.
- Plan `experiments/frontier-6-i253.plan.json`, `plan_digest`
  `sha256:9783706943e61adbbe904939f1b63bd29d079db2f19849659184895031b21a15`
  — 1 case × 2 arms × 3 repetitions = 6 slots, fixed serial order, generated
  and frozen before any launch at commit `fd32f34` on `issue-253-agent`
  (descendant of `f4f1a9c`, the merge of PR #251 — which contains #248).
- Case pinning — `case_tree_digest` `sha256:9bff942775819f77bcaea4ac589b69f030acd3031f24bc29f6481e97e312b127`,
  `grader_tree_digest` `sha256:5319a894e5011587903cec880b01ed561b0061e8827682666e7737fb3a15918f`
  (the post-#248 grader), `task_sha256`
  `sha256:f07c6facc67025597464b5d232a3f9d696856d4c5a3b376918ae078abe996f1c`
  (the clarified task — boundary corners pinned by #248). The case tree was
  clean at freeze time (no untracked residue — the provenance anomaly that
  affected the original batch's shared-bus plan digests does not recur).
- Arms — the same two frontier arm configurations as `frontier-24-i222` in
  every functional field (verified: a field-wise diff shows only the free-text
  `notes` differing).
  - `opus-5-5`, digest
    `sha256:28f97a633aeb1a6e463ef67b27b67e86f94a6bc5fa598ae1a426c5d7e56ee2fd`
    — runtime `claude-code`, requested model `claude-opus-5-5`,
    API-key bridge from `~/.config/coding-eval/anthropic-api-key`.
  - `frontier-b`, digest
    `sha256:8ddbf6fef38fe25aa3ce7f07e81007ad261dfc70d71a90e99a435133c3b253fc`
    — runtime `codex`, requested model `gpt-6-sol`, auth via the
    `codex-auth-file` credential bridge; no env names.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned) — identical to the original batch.
- Retention: `out/experiments/frontier-6-i253/` (gitignored) —
  `trials/`, `journal.jsonl`, derived arm trial configs, export/report.
- Predeclared slot ids:
  `frontier-6-i253/shared-bus-attribution-supervision/<arm>/r<rep>`.

## Pre-launch contract verification (executed before freeze — all checks green)

Per issue #253, the post-#248 task and grader were re-verified for agreement
on boundary rules before the plan was frozen:

- **Deadline precedence** — `task.md` clause 4
  (`task_sha256:f07c6fac…`) states that at the tick `scheduler.now()` reaches
  `maxTicks` the deadline is evaluated before anything else, so a `cancelAt`
  equal to `maxTicks` resolves `failed`/`deadline`; `case.json` INV-6 declares
  the same; the grader's `cancelDeadlineTie` scenario asserts it and the
  `defective-cancel-first` control fails exactly INV-6. The delivered task and
  the grader agree — no contract or grader defect was found, so no repair
  issue was needed.
- **Controls** — `npm run controls -- shared-bus-attribution-supervision`
  at `f4f1a9c` (sealed `.eval-cache` seeded): **16/16 controls match their
  declared signatures** — `reference` and `alternative` pass all invariants;
  the combined `defective` overlay and all thirteen declared `singleDefects`
  fail as declared, including `defective-cancel-first` (INV-6),
  `defective-timeout-before-drain` (INV-1),
  `defective-post-terminal-loss` (INV-4),
  `defective-message-completion` (INV-2/3/4/6), and the all-refusing
  `defective-refuse-all` (INV-1–6).
- **Per-invariant regression test** —
  `node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js`:
  **18/18 assertions pass**, covering the signature table and the isolation
  gates.
- **Runtime readiness** — `experiment --preflight` reported both arms `ready`
  (yuurei 1.3.0 doctor + credential presence; no model calls, `node` v24.22.0,
  `npm` 11.19.1). The Anthropic arm required `ANTHROPIC_API_KEY` exported
  from `~/.config/coding-eval/anthropic-api-key`.

## Stopping rules and invalid-trial taxonomy (predeclared — identical to the original batch)

Serial execution only; slot trial ids are single-use; `retries: 0`.
Launch-time infrastructure failures are `invalid_attempt`s outside judged
denominators; quota exhaustion stops the batch; a suspected grader defect
stops affected slots; a judged `fail` is triaged (frozen-submission replay
plus transcript/record inspection) before being reported as a task
failure. No replacement, retry, or added trials — none was needed.

## What ran

All 6 planned slots produced a validly judged trial on first attempts —
6 launches, 0 invalid attempts, 0 replacements, 6 judged submissions.
The journal carries `planned`, `launched`, `submission_recorded`, and
`grade_recorded` entries binding every slot; the generated report
reconciles to planned 6 / started 6 / judged 6 / invalid 0 /
unstarted 0, journal consistent across every `experiment --check` pass.

### Outcome matrix (1 case × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| shared-bus-attribution-supervision | pass/pass/pass | pass/pass/pass |

Totals: **6 pass / 0 fail** judged trials under the post-#248 grader
(`sha256:5319a894…`). Every invariant passed in every judged trial —
including **INV-6**, the invariant whose `cancelDeadlineTie` scenario flipped
all six retained `frontier-24-i222` submissions to fail under the expanded
grader. Fresh agents shown the clarified contract resolve the
cancel/deadline tie correctly.

| Slot | label | submission_digest | outcome |
|---|---|---|---|
| opus-5-5 / r1 | `trial-8f7a1df495a9` | `sha256:9927c81a…` | pass |
| frontier-b / r1 | `trial-7cc9bef50aba` | `sha256:f62ac183…` | pass |
| opus-5-5 / r2 | `trial-4cf23b88165e` | `sha256:09a747cd…` | pass |
| frontier-b / r2 | `trial-d109f5aa7dbc` | `sha256:8ea359c2…` | pass |
| opus-5-5 / r3 | `trial-12636ab609d5` | `sha256:034775f0…` | pass |
| frontier-b / r3 | `trial-0aaafcc482ed` | `sha256:539ddeab…` | pass |

Resolved identities (per `trial.json.realized.model`): `opus-5-5` →
`claude-opus-5-5` on all 3 trials; `frontier-b` → unobserved (codex does
not surface the resolved model) on all 3 — recorded as unobserved, never
inferred. Runtime versions observed: `claude-code` 2.1.314 (Claude Code),
`codex` codex-cli 0.166.0; `node` v24.22.0, `npm` 11.19.1, `yuurei` 1.3.0.

## Usage / cost

Usage observed for all 6 judged trials (`usage.observed`). Totals:
`opus-5-5` 3 trials — 52 direct input tokens plus 86,896 cache-write and
782,500 cache-read input tokens (869,448 including cache traffic) /
30,371 output tokens; `frontier-b` 3 trials — 1,238,836 input tokens
including cache reads (1,185,792 cached) / 23,806 output tokens.
Cost reported for the 3 `opus-5-5` trials (source `runtime`):
~$1.20 total ($0.35–$0.44 per trial). `frontier-b` reports cost `absent`
on all 3 trials — no estimate substituted, per `AGENTS.md` reporting
rules. Execution durations ~1.3–3.0 minutes per trial.

## Observed failures and triage

None. Zero judged failures means there is nothing to triage under the
predeclared rules: no frozen-submission replay for cause, no
contract-ambiguity adjudication, and no operational-severity assessment is
required. Per issue #253 the all-pass outcome is reported as measured — no
frontier failure is claimed or constructed.

## Evidence handoff

- **Bundle tree:** `~/coding-eval-evidence/frontier-6-i253/` — per-trial
  `request.json`, `trial.json`, `evidence-manifest.json`, frozen
  `submission/`, `grades/` (seq-1 and seq-2), `seed/` baseline repo, run
  records under `project/.yuurei/` (trace.json, manifests, logs,
  result.txt); plus `journal.jsonl`, `export.json`, `report.json`,
  `report.md`, derived arm trial configs, `BUNDLE-INFO.json`, and
  `SHA256SUMS`.
- **Manifest:** `SHA256SUMS` — a sha256 line per bundled file, verifiable
  with `shasum -a 256 --check SHA256SUMS` from the bundle root
  (558 files, including the seq-2 replay grades below).
- **Tarball:** `~/coding-eval-evidence/frontier-6-i253.tar.gz`, sha256
  `ce32c1276c12e66e091dd209ae9b79062539911b97371238827fef2978a45a78`.
- **Documented exclusions** (in `BUNDLE-INFO.json`): per-trial `prepared/`
  (regenerable host-side install) and `**/node_modules/` (agent-installed
  dependencies); the graded artifact is the frozen `submission/` tree.
- **Sanitization:** the bundle contains no credential values (env names
  and bridge references only); it is maintainer-local and not committed.

### Independent-environment replay — PASSED

The frozen submissions were replayed in an independent environment: a
fresh detached worktree at `fd32f34` (the freeze commit) with a clean
`npm ci` + `tsc` build, regrading every frozen submission via
`npm run trial -- --collect <trial-dir>` on disposable copies:

- Pre-grade verification per copy: the `submission/` tree digest equals
  `trial.json`'s recorded `submission.digest` (harness `treeDigest`) —
  **6/6 verified**; every digest-attested file present in the copy equals
  its `evidence-manifest.json` entry — **534/534 verified**, with the
  remaining manifest entries being the documented `prepared/` and
  `node_modules/` exclusions.
- Seq-2 grades appended per copy against the recorded post-#248 grader
  digest `sha256:5319a894…`: **all 6 outcomes reproduced exactly** —
  `pass` for every trial, and a per-invariant comparison of seq-1 vs seq-2
  grade files shows **zero mismatches** across all 36 invariant verdicts.
- Post-grade verification: every copy's `submission/` digest is unchanged
  (the grader evaluates its own scratch copy), and each seq-2 grade's
  `submission_digest` equals the recorded one — **6/6 verified**.
- The seq-2 grade files live in the exported bundle's per-trial
  `grades/` dirs (covered by `SHA256SUMS`, with the updated `trial.json`
  and `evidence-manifest.json`); the retained originals under `out/` keep
  only their seq-1 grades.
- Limitation: the replay ran in a fresh worktree and a clean build, but
  in the same operator session — a second human maintainer has not
  repeated the retrieval. This is the same sharing-gate class recorded
  for prior batches.

## Admission assessment

`shared-bus-attribution-supervision` passes every frozen slot under both
arms against the clarified post-#248 contract — including the
`cancelDeadlineTie` deadline-first rule that all six retained
`frontier-24-i222` submissions violated under the expanded grader. The
regrade's classification stands confirmed by direct measurement: the
earlier failures measured contract expansion, not model regression —
fresh agents shown the clarified task satisfy it.

The case is a **solved baseline**, not a demonstrated frontier failure:
recommended **REJECT** as a frontier-failure admission and **retained as
a solved baseline / regression control**. Any admission decision itself
remains separate from this measurement; the existing five-case submission
set stays unchanged.

## Follow-ups

- No new grader-fairness or execution blockers were discovered — no
  follow-up issues required by the issue's deliverables.
- The nonblocking coverage gaps F-3–F-9 follow-ups and the
  `diagnostic`-evidence ambiguity stay tracked under #219 (unchanged
  scope).
