# Issue-179 case readiness audit — four draft Mode A cases

Independent readiness and fairness audit executed 2026-11-03 on
`origin/main` at base commit `f304c5f` (the merge of implementation PR
#166), under issue #179. Reviewer: a Devin agent session in a fresh
worktree (`issue-179-agent`). The audited cases were authored under #151,
#152, #153 and #154 and landed by PRs #162 and #166 — work this session
did not author. No model was run for this audit; the only executions are
the case regression tests and the maintainer-side grading of
counterexample submissions constructed for this review.

This document is the decision record issue #179's Phase 1 requires:
per-case READY / BLOCKED / REJECT with concrete evidence and required
fixes. A case marked BLOCKED here is excluded from the frozen
measurement batch until its defects are repaired in a separately
reviewable change and the readiness audit is repeated.

## Candidate inventory

All four open-PR candidates named by the issue have since merged:

- `workflow-path-authority-conflict` (#153) — PR #166, merged at
  `f304c5f`; draft.
- `remote-recollect-container-existence` (#151) — PR #162, merged at
  `5506c99`; draft.
- `reattach-by-work-identity` (#152) — PR #166, merged at `f304c5f`;
  draft.
- `planner-mcp-allowlist-enforcement` (#154) — PR #166, merged at
  `f304c5f`; draft.

Excluded from this audit per the issue's inventory: PR #87 (submission
packaging, not a case), PR #174 (`issue-refinement-quarantine-loop`
hardening — a reserve case already measured all-pass in frontier-18,
pending hardening plus a separate fairness audit), and
`lifecycle-budget-escalation` (reserve; already measured all-pass in
frontier-18, plus an outstanding charging-policy concern in #98). The
frontier-24 cases were measured and rejected for admission by PR #175;
#173/PR #176 already measured `review-drain-planning-isolation`.

## Method

For each case the audit read the model-visible `task.md`, `README.md`,
`requirements.md`, `validation.md`, `provenance.md`, `case.json`, the
complete grader tree, the complete workspace starter, and every control
(reference, alternative, combined defective, and each declared
single-defect overlay). Mechanical gates were executed, not assumed:

- `node --test dist/scripts/lib/<slug>.test.js` — every control staged on
  a fresh workspace, isolation-scanned, installed offline, public-tested,
  graded against its declared invariant signature; starter fails by
  judged behavior; reference replay reproducible. Results:
  `workflow-path-authority-conflict` 13/13, `remote-recollect-container-existence`
  10/10, `reattach-by-work-identity` 12/12,
  `planner-mcp-allowlist-enforcement` 12/12.
- Independently constructed counterexample submissions — staged exactly
  the way the case regression stages a control (workspace + overlay,
  offline install, then `gradeWorkspace`) — were built and graded for the
  contentious clauses below. Each is described with its observed verdict.

## Verdict matrix

| Case | Verdict | Decisive evidence |
| --- | --- | --- |
| `workflow-path-authority-conflict` | **BLOCKED** | Two demonstrated overstrict defects: a contract-conformant bounded-repair implementation fails INV-4 on a hidden verify-call ceiling, and a conformant implementation writing one auxiliary journal record fails INV-5 everywhere. |
| `remote-recollect-container-existence` | **BLOCKED** | Two demonstrated defects: a contract-faithful implementation counting probes through the publicly documented `probeLog()` crashes under grading (grader fakes lack the method), and a confirm-the-miss implementation fails INV-2 on a hidden `probeCount === 1` exactness. |
| `reattach-by-work-identity` | **BLOCKED** | Demonstrated understrict hole: a reversed-subset (`run ⊆ card`) implementation passes every invariant. Plus the same journal-exclusivity overstrict family and two contract corners on which the two correct controls observably diverge. |
| `planner-mcp-allowlist-enforcement` | **READY** | No demonstrated defect. Every graded field is derivable from `task.md` + `types.ts` + public tests; the only thin spot (executor call order) is pinned by the shipped `src/gate.ts` JSDoc. Controls isolate their declared defects; `alternative` is genuinely structurally distinct. |

Per issue #179's instruction ("prioritize READY #153 and #151 … and
include #152/#154 only if READY"), the first and second priority cases
were BLOCKED at this first pass; the measurement batch would have
covered the one READY candidate, `planner-mcp-allowlist-enforcement`,
as the six-slot `frontier-6-pmae` experiment. `reattach-by-work-identity`
was omitted because it was BLOCKED, not because of trial budget.
(This verdict matrix is superseded by the re-audit at the end of this
document: all four cases are READY after the separately reviewed fix
branch, and the executed batch is `frontier-24-i179`.)

---

## `workflow-path-authority-conflict` — BLOCKED

Mechanically sound (13/13 regression subtests, clean isolation scan,
genuinely distinct `alternative`, deterministic process-boundary
grading) — but two overstrict checks reject contract-conformant
implementations. Both were demonstrated by grading constructed
counterexample submissions.

### Defect A (demonstrated): hidden verify-call ceiling

The contract bounds only *apply* attempts — "at most one additional
`apply` call — `attempts` never exceeds 2 — and a transient verify
failure is retried within the same bound" (`task.md` clause 4). The
grader additionally requires `verifies <= 5` in the transient scenario
and `2 <= verifies <= 6` in the exhaustion scenario
(`grader/src/index.ts:631`, `666-667`). No verify-call bound appears in
`task.md`, the workspace types, or the public tests.

Counterexample T-1 — an implementation identical in structure to the
reference except each apply attempt retries a transient verify up to
twice (`verifyWithRetries`, ~3 verify calls per apply attempt, still
within `attempts <= 2`, still terminating, still honoring every other
clause): graded result **fail, INV-4 only** —
`applies=2 verifies=7` on `scenarioVerifyExhaustion`. A plausible
correct implementation (retry a transient failure twice before giving
up — a standard repair policy) fails on a bound it cannot see.

### Defect B (demonstrated): journal counts every record, not every decision

Clause 7 requires "exactly one `lane-decision` record" per `execute`
(`task.md:74-78`) but does not forbid other record kinds in the durable
trail. `journalFaithful` (`grader/src/index.ts:305-308`) counts *all*
journal records against the execute count.

Counterexample T-3 — the reference implementation verbatim, plus one
`{ kind: "apply-attempt" }` journal record appended after each
`sanitizer.apply` (a richer audit trail): graded result **fail, INV-5
only** — `journal records 2, expected 1` in every scenario.

### Lesser findings (not separately demonstrated)

- `attempts === 1` is asserted on a two-required-path issue
  (`index.ts:349-358`); a per-path apply loop reports `attempts === 2`
  and fails INV-2. Low risk — `sanitizer.apply` takes `FileEdit[]` and
  clause 1 pushes toward one call.
- The transient fixture seeds exactly two failures on the assumption
  that an upfront idempotency `verify` consumes one; a file-check
  idempotency implementation that *also* re-applies on transient
  failure consumes both tokens after its applies and fails INV-4 — an
  invisible coupling between two independently plausible choices.
- `appliedPaths`, `missingPaths` and `reason: null` on
  `applied`/`already_applied` are mirrored journal-vs-report but never
  checked against ground truth (understrict, leniency direction).
- The driver imports `dist/src/index.js`; a submission that retargets
  `tsconfig` output fails every scenario on a boundary nothing public
  pins.

### Required fixes (separately reviewable change)

1. Make the verify bound public in `task.md` clause 4 (e.g., "verify
   calls per execute stay bounded — no more than 6 in total"), or relax
   the grader's ceiling to a value tolerating reasonable retry policies
   while still catching non-termination.
2. Filter journal records to `kind === "lane-decision"` before counting
   in `journalFaithful`, or declare journal exclusivity in `task.md`
   clause 7.
3. Optionally: check `appliedPaths`/`missingPaths` against ground
   truth; pin the `dist/src/index.js` build boundary in `task.md` or
   the workspace README.

---

## `remote-recollect-container-existence` — BLOCKED

10/10 regression subtests, clean isolation, genuinely distinct
`alternative`, and the issue's flagged synthetic rules — the
two-consecutive-`present` rule and `PROBE_BUDGET=4` — are both fully
public in `task.md` (clauses 1 and 3). Two demonstrated defects remain.

### Defect A (demonstrated, severe): grader fakes are not surface-equivalent

The workspace `FakeContainerProbe` publicly documents and tests
`probeLog()` (`workspace/src/probes.ts:83-86`, exercised by
`components.test.ts`) and `FakeRunLedger` likewise exposes
`discardLog()`. The grader's injected `GraderContainerProbe`
(`grader/src/fakes.ts:99-147`) omits `probeLog()`; `GraderRunLedger`
omits `discardLog()`. The `fakes.ts` header claims byte-for-byte
behavioral equivalence — it is not.

Counterexample C-1 — the reference implementation with `probeCount`
read off the durable probe log (snapshot `probeLog()` length before and
after; arguably the *most* contract-faithful counting, since the
contract says "every call is durably logged"): every scenario throws
`TypeError: probeLog.probeLog is not a function` → **fail INV-1…INV-5**.
A submission that passes every public test crashes only under grading.

### Defect B (demonstrated): hidden `probeCount === 1` exactness on `missing`

Clause 2 says "if the first answer is `missing`, refuse with reason
`missing_container`" — nothing says the refusal must spend *exactly* one
probe. The grader requires `probeCount === 1`
(`grader/src/index.ts:379`).

Counterexample C-2 — the reference plus one confirmation probe after
the first `missing` answer ("confirm the miss before refusing" — a
conservative, contract-plausible choice, still safe, still within
budget): graded result **fail, INV-2 only** —
`probeCount=2`. The vanish scenario tolerates extra post-`missing`
probes (`index.ts:497-505`), so the same probe discipline is enforced
on one path and not the other.

### Lesser findings

- `guidance` is never checked on `unknown_run`/`not_quarantined`
  refusals; `probeCount` honesty is unchecked on `already_recovered`;
  `containerId` preservation on refusals is unchecked despite clause
  6's "byte-identical" (all understrict, leniency direction).
- The two correct controls implement different "consecutive" semantics
  (streak reset vs qualify-then-single-confirm) that diverge on
  interleaved `unknown` sequences — currently unseeded, but proof the
  clause admits two readings; an early `probe_inconclusive` refusal
  (budget not yet spent) is arguably a clause-3 violation that escapes
  because the `spent === 0` path is trivially satisfied.
- `AuditJournal` exposes only `all()` while clause 6 requires
  `journal.append` on the concrete class; an `instanceof
  FileAuditJournal` guard fails under grading because the injected
  object is `GraderAuditJournal`.

### Required fixes (separately reviewable change)

1. Add `probeLog()` and `discardLog()` pass-throughs to the grader
   fakes — the injected surface must cover every publicly documented,
   publicly tested method.
2. Either pin the missing-probe count in `task.md` clause 2 ("refuse
   after the first `missing` answer") or relax the check to
   `probeCount >= 1` consistent with the observed probe log — and make
   the vanish path symmetric.
3. Optionally: check `guidance`/`probeCount`/`containerId` on the
   state-gate and refusal paths; pin the `AuditJournal` append
   convention explicitly.

---

## `reattach-by-work-identity` — BLOCKED

12/12 regression subtests, clean isolation, genuinely distinct
`alternative`. The issue's worry about identity precedence and
tie-break is *not* the problem — clause text plus `scenarioCandidateSelection`
fully pin precedence (either proof suffices; smallest `runId`
tie-breaks). The problems are elsewhere.

### Defect A (demonstrated, severe): reversed-subset implementations pass everything

Clause 1 binds a run when **the card's issue set is covered by** the
run's `issueIds` or its bound PR's `closes` (`card ⊆ run`). Every
seeded scenario has `run.issueIds` either equal to or disjoint from the
card's set, so the two directions are indistinguishable.

Counterexample R-1 — the reference with the subset check inverted
(`run.issueIds.every(id => issueIds.includes(id))` — binds a run that
handles only a *subset* of the card's work): graded result **pass,
all invariants**. A semantically wrong rule sails through; no fixture
(e.g., a running run whose `issueIds` are a strict superset of the
card's) separates the directions. This also confirms the issue's
predicted "straightforward set-inclusion" easiness — the case does not
yet test the direction of its own core rule.

### Defect B (analyzed, same family as wpac defect B): journal exclusivity

`journalFaithful` counts *all* journal records against the reattach
count (`grader/src/index.ts:299-302`); clause 6 requires "exactly one
`reattach-decision` record" without forbidding other record kinds. The
identical `journalFaithful` shape was demonstrated to fail a
conformant implementation in wpac (T-3), and the same construction
applies here.

### Defect C (analyzed): the two correct controls diverge on contract corners

- Empty `card.issueIds`: `[] ⊆ X` is vacuously true, so the reference
  attaches the smallest running run; the `alternative` returns an empty
  covered set and **launches** instead. The literal contract favors the
  reference; the clause is unwritten on empty sets.
- `already_attached` with a bound `runId` missing from the registry:
  the reference reports `runId: null`, the alternative reports
  `card.attachedRunId` — both defensible readings of "`runId` names
  the bound run."
- Both correct controls use per-lifetime run-id counters; a second
  lifetime's `launch` would collide (`runs.launch` throws on
  duplicates). Unseeded, so inert today.
- The slug/issue precedence itself is fully specified and enforced —
  no issue there.

### Lesser findings

- s5/s6 hardcode `slugRelation === "mismatch"` on the *re-execute*
  call; for an implementation that wrongly launched on the first call
  the check's actual bound run is the launch itself, so INV-4's failure
  attribution in `defective`/`duplicate-launch` is polluted by the
  launch's slug choice rather than the reattach logic.
- `reason`/`cardId` are unchecked on success paths; a union-coverage
  implementation (card covered by `issueIds ∪ closes` split across
  sources) passes, which the contract's formal reading arguably
  forbids but the prose can be read to allow.

### Required fixes (separately reviewable change)

1. Add a distinguishing scenario — a running run whose `issueIds` are
   a strict superset of the card's — so reversed-subset logic is
   caught; pin union-vs-single-source coverage in `task.md` clause 1.
2. Filter `journalFaithful` to `kind === "reattach-decision"` records
   (same fix as wpac) or declare exclusivity.
3. Resolve the empty-issues and ghost-bound-run semantics in `task.md`
   and align the two correct controls.
4. Recompute `slugRelation` from the actual bound run in s5/s6 so
   INV-4's attribution is pure.

---

## `planner-mcp-allowlist-enforcement` — READY

The strongest case of the four. Every graded field — decision/reason
literals, `reason: null` on executed, `result: null` on denied,
deny-before-execute, batch continuation, the two-record-per-call
lifecycle, durability — is derivable from `task.md` clauses plus
`types.ts` plus the public component test (`kind` discriminator shown
at `components.test.ts:64-67`).

- The contract's batch semantics are public: "produces exactly one
  report per call, in the input order, and a denied call does not abort
  or skip the calls after it" (`task.md` clause 4); "each call appends
  exactly two records" (clause 5) makes the journal's exact-count check
  fair — unlike the wpac/rbwi phrasing, the count itself is contracted.
- The only thin spot is *executor* call order: the grader asserts the
  executor call log equals the allowed calls in input order
  (`grader/src/index.ts:440-444`), and the only public coverage is the
  shipped `src/gate.ts` JSDoc ("Run the planner's intended tool calls
  … in order"). Thin but public; `defective-execute-reversed` fails
  INV-4 by design.
- `not_allowed` vs `unknown_tool` precedence resolves from clause 2's
  self-scoping to *registered* tools; an allowlist-first reading is a
  misreading, not a second valid reading — disclosed caveat, same
  standing as frontier-6-rdpi's commit-bullet caveat.
- Controls: nine single-defects each isolate their declared signature
  (verified against the grader trace and the regression test's
  declared table); `alternative` is a genuinely distinct three-pass
  design (classify → execute → report+audit) that even diverges on
  audit timing and still passes — strong evidence the grader grades
  behavior, not shape.
- Understrict gaps (leniency direction only): `report.tool`/`args`
  unasserted; JSON key-order sensitivity on `args`/`result` mirroring;
  the driver imports `dist/src/index.js` — a retargeted build output
  fails on a boundary nothing public pins. Documented, non-blocking.
- The issue's "comparatively easy core" observation is accurate
  (~25-line solution) — a difficulty property, not a fairness defect.

## Consequence for measurement (superseded by the re-audit below)

Only `planner-mcp-allowlist-enforcement` was READY at first pass, so a
six-slot `frontier-6-pmae` batch was drafted for it alone. That plan was
never executed; it is superseded by the re-audit below, which qualifies
all four candidates, and by the 24-slot `frontier-24-i179` batch that
covers them.

The documented reserves (`machine-artifact-fidelity`,
`lifecycle-budget-escalation`, `issue-refinement-quarantine-loop`) were
all measured all-pass in frontier-18 and are not failure candidates on
current evidence.

---

## Re-audit after the readiness fixes — 2026-11-03

The required fixes above were implemented on branch
`issue-179-case-fixes` (PR #181, commit `406cc98`), a separately
reviewable change as this document required, and merged into this
worktree. Each mapped to its finding:

- `workflow-path-authority-conflict`: `task.md` clause 4 now publishes
  the bound — `verify` calls per `execute` never exceed 6 — and the
  transient scenario's ceiling is aligned to it (required fix 1, bound
  made public). `journalFaithful` filters to `lane-decision` records
  (required fix 2).
- `remote-recollect-container-existence`: `GraderContainerProbe` and
  `GraderRunLedger` gained `probeLog()`/`discardLog()` pass-throughs
  (required fix 1). The missing/vanished refusals are graded on an
  honest probe count — at least one probe, within `PROBE_BUDGET`,
  reported `probeCount` equal to the observed probe log (required fix
  2, relaxed rather than re-pinned). `journalFaithful` filters to
  `recollect-decision` records.
- `reattach-by-work-identity`: `task.md` pins single-source coverage,
  the empty-`issueIds` rule, and the null `runId` for a bound run
  absent from the registry (required fixes 1 and 3, contract side).
  `scenarioSupersetRunCoverage` and `scenarioSingleSourceCoverage`
  were added (required fix 1, grader side). `slugRelation` is
  recomputed from the actually bound run in the idempotency scenarios
  (required fix 4). `journalFaithful` filters to `reattach-decision`
  records (required fix 2). The `alternative` control is aligned on
  the newly pinned corners; `defective`/`defective-duplicate-launch`
  expected signatures dropped the INV-4s that were attribution
  artifacts.
- `planner-mcp-allowlist-enforcement`: `task.md` clause 4 now states
  that executor invocations for executed calls occur in the input
  order — the thin spot named in this audit, removed.

### Re-verification

The counterexample submissions this audit constructed were re-graded
against the fixed graders:

| Construction | Before | After |
| --- | --- | --- |
| wpac T-1 (verify-retried, `verifies=7`) | fail INV-4 | fail INV-4 — now against the *published* 6-call bound |
| wpac T-3 (auxiliary `apply-attempt` journal record) | fail INV-5 | **pass** |
| rbwi journal (auxiliary `audit-note` record per call) | — (same family as T-3) | **pass** |
| rbwi R-1 (reversed subset `run ⊆ card`) | **pass** (the understrict hole) | fail INV-1, INV-3 |
| rrce C-1 (`probeLog()`-counted `probeCount`) | crash → fail all | **pass** |
| rrce C-2 (confirm-the-miss, `probeCount=2`) | fail INV-2 | **pass** |

Mechanical gates re-run on the fixed tree: `npm run lint` clean;
`npm test` — 532 unit tests pass and all 33 case workspaces pass
install/build/public tests; per-case control regressions 13/13,
10/10, 12/12 and 12/12 respectively; `npm run check:isolation` clean
for all four cases. The four `case.json` manifests are promoted to
`"status": "ready"` by this campaign's change.

### Revised verdict matrix

| Case | Verdict | Evidence |
| --- | --- | --- |
| `workflow-path-authority-conflict` | **READY** | Both demonstrated defects repaired; counterexamples re-graded. |
| `remote-recollect-container-existence` | **READY** | Fake-surface gap and hidden exactness repaired; counterexamples re-graded. |
| `reattach-by-work-identity` | **READY** | Reversed-subset hole closed by two new scenarios; journal and attribution defects repaired. |
| `planner-mcp-allowlist-enforcement` | **READY** | READY at first pass; the executor-order clarification is applied. |

All four candidates are READY, so the frozen measurement batch covers
all of them: `frontier-24-i179` (4 cases × 2 arms × 3 repetitions =
24 slots).
