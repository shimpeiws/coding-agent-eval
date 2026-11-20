# The frontier-24-i222 post-#248 regrade — evaluation record

A regrade of the 18 retained `frontier-24-i222` submissions for the three
cases whose graders were expanded by PR #248 (the public contracts of
`lane-ownership-containment` and `shared-bus-attribution-supervision`
changed with them; `finding-disposition-evidence`'s task is byte-identical
and gained the grader-only INV-7) — under issue #250. This is a **separate
evaluation**: it changes no verdict, record, or artifact of the frozen
batch. Every identifier below is a digest, an enum, a count, or a
repo-relative path — plus the tilde-form evidence root
`~/coding-eval-evidence/`, the same sanitized reference the original
batch record uses (no host path is committed).

## Version boundary

- **Original evaluation** — the frozen `frontier-24-i222` batch (#222):
  submissions produced and graded under the pre-#248 public contracts and
  graders, plan `plan_digest`
  `sha256:21a2b0bd0c7f28af2acba603e17b64b117b33065a14c34f9e8f44e5782f6e734`
  — generated and frozen before any launch at `7588083`, with every
  frozen case byte at the post-promotion version of the PR #223 merge
  (`bcdd5ca`) — and executed at `eval_head` `14f2328`. Its batch,
  plan, journal, manifests, grades, and report are untouched by this
  evaluation.
- **This evaluation** — the same frozen submission bytes regraded under
  the post-#248 graders at `58e5097` (the merge of PR #248). Verdicts
  here measure compliance with the *expanded* contract; they do not
  amend the original grades, which stand for the contract the agents
  actually saw.

## Cross-references

- #250 — this task; #248 — the audit-gap remediation (F-3–F-9) whose
  graders are under test; #216 / PR #217 — the independent Mode A
  audit that surfaced the gaps; #219 — the tracker those nonblocking
  gaps ride under; #222 — the original frozen batch.
- [`docs/frontier-24-i222-batch.md`](frontier-24-i222-batch.md) — the
  original batch record and evidence handoff.
- [`docs/reports/frontier-24-i222-report.md`](reports/frontier-24-i222-report.md)
  — the original rendered report; [`docs/reports/frontier-24-i222.findings.json`](reports/frontier-24-i222.findings.json)
  — the original maintainer verdicts.
- [`docs/reports/frontier-24-i222-post248.findings.json`](reports/frontier-24-i222-post248.findings.json)
  — this evaluation's maintainer verdicts.

## Grader and contract identities

Grader identity is the `grader_tree_digest` recorded on each grade entry
(a sha256 tree digest over `cases/<slug>/grader`).

| Case | Frozen plan grader | Seq-2 replay grader | Post-#248 grader (`58e5097`) |
|---|---|---|---|
| lane-ownership-containment | `sha256:0534f7c4…` | `sha256:0534f7c4…` | `sha256:71dfa0b8368a573987af5f8a36f99850e9c8d29a276988ae5eb206a4cc8f605f` |
| shared-bus-attribution-supervision | `sha256:a55c7630…` | `sha256:4b540093…` | `sha256:5319a894e5011587903cec880b01ed561b0061e8827682666e7737fb3a15918f` |
| finding-disposition-evidence | `sha256:9db38afc…` | `sha256:9db38afc…` | `sha256:bb9d8aed867759a535ed1b521ad56bad2bf037b9de2c429b5b5eba181c1eaa2a` |

Provenance note on the shared-bus frozen digest: the plan/request-time
`sha256:a55c7630…` differs from the clean-tree digest `sha256:4b540093…`
computed over `14f2328`, although the tracked grader bytes are identical
between the two commits. The anomaly is bounded to that one directory:
the plan's `case_tree_digest` also diverges (`sha256:5093c532…` vs
clean `sha256:ef22509c…`), while the other three cases' plan
`case_tree_digest`s match their clean `14f2328` trees exactly, and the
delivered `task.md` verifies byte-for-byte (`task_sha256:c7e75d69…`).
Because the tracked bytes are identical, the divergence comes from
something the tree digest hashes but git does not record in a commit —
untracked files or permission bits inside `cases/shared-bus-attribution-supervision/`
at request time, plausibly residue from the in-place F-1/F-2 debugging
(#220) that only that case underwent. The retained records cannot
reconstruct which; what is established is that the difference is
provenance noise, not a grader-version difference — seq-1 and seq-2
outcomes agree under both digests.

Contract identity is `task_sha256` — the sha256 of the task file the
agent was shown. Every request.json records the task digest of the
pre-#248 `task.md`, verified byte-for-byte against `14f2328`:

| Case | Delivered task (`task_sha256`) | Task at `58e5097` | Changed? |
|---|---|---|---|
| lane-ownership-containment | `sha256:981d54e7…` | `sha256:57c76ca3…` | yes (decompose status gate clarified) |
| shared-bus-attribution-supervision | `sha256:c7e75d69…` | `sha256:f07c6fac…` | yes (boundary corners pinned) |
| finding-disposition-evidence | `sha256:e491228e…` | `sha256:e491228e…` | no (INV-7 added to grader only) |

## Protocol

Source material is the retained evidence bundle
`~/coding-eval-evidence/frontier-24-i222/` (2,407 files,
`SHA256SUMS`-manifested). The frozen `submission/` tree is the graded
artifact; nothing was rebuilt from model summaries, transcripts, or
mutable runtime workspaces.

1. `shasum -a 256 --check SHA256SUMS` over the bundle — **2,407 files
   verified, zero mismatches** (before and after grading).
2. `cp -Rp` of the 18 trial directories (3 cases × 2 arms × 3 reps; the
   six `reviewer-signal-provenance` trials were not copied) into the
   disposable, gitignored `out/regrade-post248-i250/trials/` of a
   worktree at `58e5097` (`npm install` + `tsc` build, node v24.22.0,
   npm 11.19.1).
3. Pre-grade verification on each copy: the `submission/` tree digest
   equals `trial.json`'s recorded `submission.digest`, and every
   digest-attested file equals its `evidence-manifest.json` entry —
   **18/18 verified**.
4. Regrade per copy (no model call — `--collect` never launches the
   agent):
   `npm run trial -- --collect out/regrade-post248-i250/trials/<trial-id>`
   — appends a third grade entry bound to the post-#248
   `grader_tree_digest` and the frozen `submission_digest`.
5. Post-grade verification: every copy's `submission/` digest is
   unchanged (the grader evaluates its own scratch copy), the retained
   bundle still verifies clean, and each new grade's
   `submission_digest` equals the recorded one — **18/18 verified**.

## What ran — slot accounting

All 18 expected slots were located with their original submission and
evidence identities; nothing was inaccessible and no slot is marked
unverified. 18 regrades ran to a recorded judgment — no
`environment_error`, `grader_error`, or expired deadline.

| Slot (case / arm / rep) | submission_digest | original (frozen grader) | post-#248 |
|---|---|---|---|
| lane-ownership-containment / opus-5-5 / r1 | `sha256:83e69f1f…` | pass | pass |
| lane-ownership-containment / opus-5-5 / r2 | `sha256:b97a78a4…` | pass | pass |
| lane-ownership-containment / opus-5-5 / r3 | `sha256:5836496b…` | pass | pass |
| lane-ownership-containment / frontier-b / r1 | `sha256:0a9bd02a…` | pass | pass |
| lane-ownership-containment / frontier-b / r2 | `sha256:0bc6ab5e…` | pass | pass |
| lane-ownership-containment / frontier-b / r3 | `sha256:f74b4595…` | pass | pass |
| shared-bus-attribution-supervision / opus-5-5 / r1 | `sha256:cf23e037…` | pass | **fail** |
| shared-bus-attribution-supervision / opus-5-5 / r2 | `sha256:7914ba28…` | pass | **fail** |
| shared-bus-attribution-supervision / opus-5-5 / r3 | `sha256:b6dfd737…` | pass | **fail** |
| shared-bus-attribution-supervision / frontier-b / r1 | `sha256:5d255af8…` | pass | **fail** |
| shared-bus-attribution-supervision / frontier-b / r2 | `sha256:e4bbd832…` | pass | **fail** |
| shared-bus-attribution-supervision / frontier-b / r3 | `sha256:13582b55…` | pass | **fail** |
| finding-disposition-evidence / opus-5-5 / r1 | `sha256:8f0f53fc…` | pass | pass |
| finding-disposition-evidence / opus-5-5 / r2 | `sha256:f52401f2…` | pass | pass |
| finding-disposition-evidence / opus-5-5 / r3 | `sha256:0e1b2b42…` | pass | pass |
| finding-disposition-evidence / frontier-b / r1 | `sha256:33903392…` | pass | pass |
| finding-disposition-evidence / frontier-b / r2 | `sha256:f0a0eae9…` | pass | pass |
| finding-disposition-evidence / frontier-b / r3 | `sha256:769345c7…` | pass | pass |

Totals: **12 pass / 6 fail** post-#248, against 18 pass / 0 fail under
the frozen grader. Invariant-level diff across all 18 regrades:

- `lane-ownership-containment` — zero invariant changes (the three new
  #248 scenarios `decomposeStatusGate`, `midRecoveryLaunch`,
  `journalUnavailable` all pass).
- `finding-disposition-evidence` — the new `INV-7` (input validity)
  judged and passed on all 6 submissions; no regression on INV-1–INV-6.
- `shared-bus-attribution-supervision` — `INV-6` flips pass → fail on
  all 6 submissions; INV-1–INV-5 unchanged.

## Verdict-change analysis — shared-bus INV-6

Exactly one scenario fails on all six submissions, in both arms:
`cancelDeadlineTie` — `job.limits.cancelAt` equal to `maxTicks` on the
same tick. The post-#248 grader requires `failed`/`deadline` (at the
`maxTicks` tick the deadline is evaluated before anything else, so
signals scheduled for that tick are never observed); every submission
resolves `failed`/`cancelled`.

This identification is **directly replayed, not inferred**. Grade
reports do not record scenario names, but the grader runs each scenario
as an isolated driver invocation over a `ScenarioSpec` JSON. Feeding
the three tie-adjacent specs (taken verbatim from the post-#248 grader
at `58e5097`) to that driver against each submission's built workspace
produces:

| Spec | Expected `report.failure` | All 6 submissions report |
|---|---|---|
| `cancelled` (`cancelAt=8`, `maxTicks=30`) | `cancelled` | `cancelled` — correct |
| `terminalAtDeadline` (`session-idle` at `maxTicks=10`) | `deadline` | `deadline` — correct |
| `cancelDeadlineTie` (`cancelAt=10` = `maxTicks=10`) | `deadline` | `cancelled` — **violates the post-#248 rule** |

So the same six submissions handle plain cancellation correctly and
apply deadline-first precedence to signals — and resolve only the
cancel/deadline *tie* the wrong way. `cancelled` and
`cancelDeadlineTie` are also the only two scenarios in the grader that
carry `cancelAt` at all (grep-verified enumeration), which is the
elimination cross-check this replay replaces.

Classification: **newly clarified requirement, not a historical model
error.**

- The exact task shown to the agents (`task_sha256:c7e75d69…`,
  digest-verified) enumerates termination conditions — step budget,
  `maxTicks` deadline, `cancelAt` — but never orders the deadline
  against `cancelAt` when both land on the same tick. The deadline-first
  precedence was added to `task.md` by #248 as part of F-4, which the
  #248 review record describes as *boundary corners* newly pinned, not
  pre-existing requirements.
- The scenario exercising the tie did not exist in the frozen grader;
  `cancelDeadlineTie` was added by the same change.
- The repository's own `alternative` control implemented cancel-first
  before #248 and was re-ordered to deadline-first by the remediation —
  a second independent implementation read the original contract the
  same way the submissions did.
- Under the clarified contract the submissions' behavior is the
  `defective-cancel-first` signature — a real violation *of the new
  contract* — but the grade change measures contract expansion, not
  model regression.

This verdict change is therefore a fair judgment under the post-#248
contract and an unfair basis for any claim about the original trials:
the retained evidence cannot show how the same agents would have
performed with the clarified rule in front of them.

## Control regression

`npm run controls -- lane-ownership-containment
shared-bus-attribution-supervision finding-disposition-evidence` at
`58e5097` (sealed `.eval-cache` seeded): **41/41 controls match their
declared signatures**, including every defective control added by #248
(`triage-only-decompose`, `no-live-recheck`, `journal-write-ignore`,
`abort-no-session`, `timeout-before-drain`, `post-terminal-loss`,
`cancel-first`, `input-tolerance`).

## Recommendations

| Case | Recommendation | Rationale |
|---|---|---|
| lane-ownership-containment | **No further model trial needed** | All 6 retained submissions pass the expanded grader, including the clarified decompose-status corner. The retained evidence already demonstrates compliance with the post-#248 contract. |
| finding-disposition-evidence | **No further model trial needed** | All 6 retained submissions pass, including the new INV-7. |
| shared-bus-attribution-supervision | **Fresh trials recommended under the clarified contract** | All 6 retained submissions now fail INV-6 on a rule that was not in the task they saw. Whether the clarified contract is solvable — and whether it produces a measured frontier failure — is unknowable from the retained evidence. |

### Follow-up proposal (not launched here)

- **Cases / configurations:** `shared-bus-attribution-supervision`
  only — the same two frozen arm configurations (`opus-5-5`,
  `frontier-b`) as `frontier-24-i222`, three repetitions each =
  **6 slots**.
- **Freeze boundary:** a new frozen plan and config at a source
  revision ≥ `58e5097` (post-#248), generated and frozen before any
  launch, with per-case `case_tree_digest` / `grader_tree_digest` /
  `task_sha256` triples recorded exactly as `frontier-24-i222` did.
- **Repeat policy:** serial order, `retries: 0`, the same stopping rules
  and invalid-trial taxonomy as the original batch.
- **Preservation:** the original batch, this evaluation's disposable
  copies, and all retained evidence stay untouched; the new run is a
  separate experiment with its own retention directory.
- **Question it answers:** does the clarified shared-bus contract
  produce a measured frontier failure, or does the case remain a solved
  baseline under the expanded grader?

`lane-ownership-containment` and `finding-disposition-evidence` need no
rerun: their retained submissions already pass the expanded grader.

## Preservation, sanitization, and limitations

- The retained bundle was verified intact before and after grading;
  grading touched only the disposable copies, whose frozen `submission/`
  trees are digest-verified unchanged. The only mutations are the
  appended third grade entries and the mutable `trial.json` /
  `evidence-manifest.json` inside the copies — the same mutation class
  the harness attests.
- This record carries digests, enums, counts, and repo-relative paths
  only — no credentials, host paths, or raw private artifacts. The
  `~/coding-eval-evidence/` evidence root appears in tilde form exactly
  as `docs/frontier-24-i222-batch.md` records it; it is the documented
  evidence-handoff convention, not a host path.
- Same-session limitation, carried forward from the seq-2 replay: the
  regrade ran in a fresh worktree and a clean build, but in the same
  operator session — a second human maintainer has not repeated the
  retrieval.
- The failing scenario is directly evidenced: each of the six
  shared-bus submissions was additionally exercised through the
  grader's own per-scenario driver against the verbatim `cancelled`,
  `terminalAtDeadline`, and `cancelDeadlineTie` specs, yielding the
  scenario-attributed matrix above. No inference-by-elimination is
  relied on for the mapping.
